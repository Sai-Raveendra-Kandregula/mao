import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { useAuth } from '../../context/auth'
import {
  getActiveCues,
  parseCueTextSegments,
  parseWebVTT,
  type SubtitleCue,
} from '#lib/subtitles'

export interface SubtitleOverlayProps {
  videoRef: React.RefObject<HTMLVideoElement | null>
  mediaFileId?: number
  subtitleTrackId?: number
  subtitleLabel?: string
  subtitleLang?: string
  actualStreamStartTime: number
  isDirectStream: boolean
  subtitleOffset?: number
  controlsVisible?: boolean
  isForced?: boolean
  inStagingContainer?: boolean
}

function SubtitleOverlayBase({
  videoRef,
  mediaFileId,
  subtitleTrackId,
  subtitleLabel = 'Subtitles',
  subtitleLang = 'en',
  actualStreamStartTime,
  isDirectStream,
  subtitleOffset = 0,
  controlsVisible = false,
  isForced = false,
  inStagingContainer = false,
}: SubtitleOverlayProps) {
  const [streamedCues, setStreamedCues] = useState<SubtitleCue[] | null>(null)
  const [activeCues, setActiveCues] = useState<SubtitleCue[]>([])
  const [isInPiP, setIsInPiP] = useState(false)
  const lastCueKeyRef = useRef('')
  const pipTrackRef = useRef<TextTrack | null>(null)

  const { activeProfile } = useAuth()
  const subStyle = activeProfile?.subtitle_preferences?.style ?? 'white_on_black'
  const bgTransparency = activeProfile?.subtitle_preferences?.bg_transparency ?? 20
  const bgAlpha = Math.max(0, Math.min(1, (100 - bgTransparency) / 100))
  const isYellowText = subStyle === 'yellow_on_black'

  const enabled = Boolean(mediaFileId && subtitleTrackId && subtitleTrackId > 0)
  const startParam = !isDirectStream && actualStreamStartTime > 0 ? Math.floor(actualStreamStartTime) : 0

  // Clear streamed cues immediately when track or HLS seek offset changes to avoid flashing stale cues
  useEffect(() => {
    setStreamedCues(null)
    lastCueKeyRef.current = ''
  }, [mediaFileId, subtitleTrackId, startParam])

  const { data: queryCues = [] } = useQuery({
    queryKey: ['subtitle-vtt', mediaFileId, subtitleTrackId, startParam],
    queryFn: async ({ signal }) => {
      setStreamedCues(null)
      const qs = startParam > 0 ? `?start=${startParam}` : ''
      const res = await fetch(`/api/media/${mediaFileId}/subtitles/${subtitleTrackId}.vtt${qs}`, {
        signal,
      })
      if (!res.ok) {
        throw new Error(`Failed to fetch subtitles (${res.status})`)
      }

      if (!res.body) {
        const text = await res.text()
        return parseWebVTT(text)
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let accumulated = ''
      let lastCueCount = 0
      let lastEmitTime = 0

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        accumulated += decoder.decode(value, { stream: true })
        // Incrementally parse complete WebVTT blocks, throttled to avoid main-thread stalls
        const now = performance.now()
        if (lastCueCount === 0 || now - lastEmitTime >= 250) {
          const lastBreak = accumulated.lastIndexOf('\n\n')
          if (lastBreak > 0) {
            const partial = parseWebVTT(accumulated.slice(0, lastBreak))
            if (partial.length > lastCueCount) {
              lastCueCount = partial.length
              lastEmitTime = now
              if (!signal.aborted) {
                setStreamedCues(partial)
              }
            }
          }
        }
      }

      accumulated += decoder.decode()
      const finalCues = parseWebVTT(accumulated)
      if (!signal.aborted) {
        setStreamedCues(null)
      }
      return finalCues
    },
    enabled,
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: 1,
  })

  const cues = streamedCues ?? queryCues

  // Track Picture-in-Picture state (standard PiP + Safari webkitPresentationMode)
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const syncPiPState = () => {
      const webkitVideo = video as HTMLVideoElement & { webkitPresentationMode?: string }
      const active =
        document.pictureInPictureElement === video ||
        webkitVideo.webkitPresentationMode === 'picture-in-picture'
      setIsInPiP(active)
    }

    syncPiPState()
    video.addEventListener('enterpictureinpicture', syncPiPState)
    video.addEventListener('leavepictureinpicture', syncPiPState)
    video.addEventListener('webkitpresentationmodechanged', syncPiPState)
    return () => {
      video.removeEventListener('enterpictureinpicture', syncPiPState)
      video.removeEventListener('leavepictureinpicture', syncPiPState)
      video.removeEventListener('webkitpresentationmodechanged', syncPiPState)
    }
  }, [videoRef])

  // Programmatic TextTrack + VTTCue bridge for Picture-in-Picture
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    let track = pipTrackRef.current
    if (!track) {
      try {
        track = video.addTextTrack('subtitles', subtitleLabel, subtitleLang)
        pipTrackRef.current = track
      } catch {
        return
      }
    }

    // Clear existing cues
    if (track.cues) {
      while (track.cues.length > 0) {
        track.removeCue(track.cues[0])
      }
    }

    if (!enabled || !isInPiP || cues.length === 0) {
      track.mode = 'disabled'
      return
    }

    const baseOffset = isDirectStream ? 0 : actualStreamStartTime
    const VTTCueCtor = typeof window !== 'undefined' ? window.VTTCue : undefined

    if (VTTCueCtor) {
      for (const cue of cues) {
        const localStart = cue.start - baseOffset + subtitleOffset
        const localEnd = cue.end - baseOffset + subtitleOffset
        if (localEnd <= 0) continue
        try {
          track.addCue(new VTTCueCtor(Math.max(0, localStart), localEnd, cue.text))
        } catch {
          // Ignore malformed cue ranges
        }
      }
    }

    track.mode = 'showing'
  }, [
    videoRef,
    enabled,
    cues,
    subtitleLabel,
    subtitleLang,
    actualStreamStartTime,
    isDirectStream,
    subtitleOffset,
    isInPiP,
  ])

  // Sync custom overlay to actual stream timestamp using rAF while playing
  useEffect(() => {
    const video = videoRef.current
    if (!video || !enabled || cues.length === 0) {
      lastCueKeyRef.current = ''
      setActiveCues((prev) => (prev.length === 0 ? prev : []))
      return
    }

    const baseOffset = isDirectStream ? 0 : actualStreamStartTime
    let rafId: number | null = null

    const updateCues = () => {
      if (video.readyState < 1) return
      const movieTime = baseOffset + (video.currentTime || 0) - subtitleOffset
      const next = getActiveCues(cues, movieTime)
      const nextKey = next.map((c) => `${c.start}:${c.end}:${c.text}`).join('\n---\n')
      if (nextKey !== lastCueKeyRef.current) {
        lastCueKeyRef.current = nextKey
        setActiveCues(next)
      }
    }

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    }

    const tick = () => {
      updateCues()
      if (!video.paused && !video.ended) {
        rafId = requestAnimationFrame(tick)
      } else {
        rafId = null
      }
    }

    const startLoop = () => {
      stopLoop()
      updateCues()
      if (!video.paused && !video.ended) {
        rafId = requestAnimationFrame(tick)
      }
    }

    updateCues()
    if (!video.paused && !video.ended) {
      rafId = requestAnimationFrame(tick)
    }

    video.addEventListener('play', startLoop)
    video.addEventListener('playing', startLoop)
    video.addEventListener('pause', stopLoop)
    video.addEventListener('ended', stopLoop)
    video.addEventListener('seeked', updateCues)
    video.addEventListener('timeupdate', updateCues)
    video.addEventListener('loadeddata', updateCues)

    return () => {
      stopLoop()
      video.removeEventListener('play', startLoop)
      video.removeEventListener('playing', startLoop)
      video.removeEventListener('pause', stopLoop)
      video.removeEventListener('ended', stopLoop)
      video.removeEventListener('seeked', updateCues)
      video.removeEventListener('timeupdate', updateCues)
      video.removeEventListener('loadeddata', updateCues)
    }
  }, [videoRef, enabled, cues, actualStreamStartTime, isDirectStream, subtitleOffset])

  const renderedCues = useMemo(() => {
    return activeCues.map((cue, idx) => {
      const lines = cue.text.split('\n')
      return (
        <div
          key={`${cue.start}-${cue.end}-${idx}`}
          style={isForced ? undefined : { backgroundColor: `rgba(0, 0, 0, ${bgAlpha})` }}
          className={cn(
            'max-w-[82vw] px-4 py-1.5 text-center leading-snug font-medium',
            isForced
              ? 'text-xl sm:text-2xl md:text-3xl lg:text-4xl text-amber-400 [text-shadow:0_2px_6px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,0.95)]'
              : cn(
                  'rounded-lg text-lg shadow-lg sm:text-xl md:text-2xl lg:text-3xl',
                  bgAlpha > 0
                    ? 'backdrop-blur-[2px]'
                    : '[text-shadow:0_2px_6px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,0.95)]',
                  isYellowText ? 'text-yellow-300' : 'text-white'
                )
          )}
        >
          {lines.map((line, lineIdx) => {
            const segments = parseCueTextSegments(line)
            return (
              <Fragment key={lineIdx}>
                {lineIdx > 0 && <br />}
                {segments.map((seg, segIdx) => (
                  <span
                    key={segIdx}
                    className={cn(
                      seg.italic && 'italic',
                      seg.bold && 'font-bold',
                      seg.underline && 'underline'
                    )}
                  >
                    {seg.text}
                  </span>
                ))}
              </Fragment>
            )
          })}
        </div>
      )
    })
  }, [activeCues, bgAlpha, isYellowText, isForced])

  if (!enabled || isInPiP || renderedCues.length === 0) {
    return null
  }

  return (
    <div
      aria-live="off"
      className={cn(
        'pointer-events-none absolute inset-x-0 z-35 flex flex-col items-center gap-2 px-6',
        inStagingContainer
          ? 'bottom-0'
          : cn(
              'transition-[bottom] duration-200 ease-out',
              controlsVisible
                ? 'bottom-40 sm:bottom-44'
                : isForced
                  ? 'bottom-24 sm:bottom-28'
                  : 'bottom-10 sm:bottom-14'
            )
      )}
    >
      {renderedCues}
    </div>
  )
}

export const SubtitleOverlay = memo(SubtitleOverlayBase)
