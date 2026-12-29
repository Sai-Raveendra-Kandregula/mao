import { useEffect, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from 'react'
import Hls from 'hls.js'
import { isWebOS } from '#lib/platform'
import type { PlaybackSessionResponse } from '../../api/generated/types/PlaybackSessionResponse'
import type { PlaybackActivityEvent } from './use-playback-activity'

interface PlaybackErrorState {
  title: string
  message: string
  details?: string
}

interface UseHlsPlayerOptions {
  videoRef: RefObject<HTMLVideoElement | null>
  hlsRef: MutableRefObject<Hls | null>
  hlsUrl: string | undefined
  isDirectStream: boolean
  playbackSession: PlaybackSessionResponse | null
  isInitialLoadRef: MutableRefObject<boolean>
  wasPlayingBeforeSeekRef: MutableRefObject<boolean>
  isPlayingRef: MutableRefObject<boolean>
  hasUserPausedRef: MutableRefObject<boolean>
  isSeekingRef: MutableRefObject<boolean>
  pendingSeekTargetRef: MutableRefObject<number | null>
  setCurrentTime: Dispatch<SetStateAction<number>>
  setIsSeeking: Dispatch<SetStateAction<boolean>>
  setIsBuffering: Dispatch<SetStateAction<boolean>>
  setIsPlaybackRunning: Dispatch<SetStateAction<boolean>>
  setIsBackgroundBuffering: Dispatch<SetStateAction<boolean>>
  setPlaybackError: Dispatch<SetStateAction<PlaybackErrorState | null>>
  sendPlaybackActivity: (eventType: PlaybackActivityEvent, details?: string, keepalive?: boolean) => void
}

/**
 * Attaches direct-play or HLS playback sources to `<video>` with hls.js error recovery.
 */
export function useHlsPlayer({
  videoRef,
  hlsRef,
  hlsUrl,
  isDirectStream,
  playbackSession,
  isInitialLoadRef,
  wasPlayingBeforeSeekRef,
  isPlayingRef,
  hasUserPausedRef,
  isSeekingRef,
  pendingSeekTargetRef,
  setCurrentTime,
  setIsSeeking,
  setIsBuffering,
  setIsPlaybackRunning,
  setIsBackgroundBuffering,
  setPlaybackError,
  sendPlaybackActivity,
}: UseHlsPlayerOptions) {
  useEffect(() => {
    const video = videoRef.current
    if (!video || !hlsUrl) return

    const isInitial = isInitialLoadRef.current
    isInitialLoadRef.current = false
    const shouldPlay =
      isInitial || wasPlayingBeforeSeekRef.current || isPlayingRef.current || !hasUserPausedRef.current

    setIsBuffering(true)
    setIsPlaybackRunning(false)
    setPlaybackError(null)

    if (isDirectStream) {
      if (hlsRef.current) {
        hlsRef.current.stopLoad()
        hlsRef.current.detachMedia()
        hlsRef.current.destroy()
        hlsRef.current = null
      }

      const initialStart = playbackSession?.start_seconds || 0
      const applyStartAndPlay = () => {
        if (initialStart > 0) {
          video.currentTime = initialStart
          setCurrentTime(initialStart)
        }
        if (shouldPlay) {
          video.play().catch(() => {})
        }
      }

      video.src = hlsUrl
      if (video.readyState >= 1) {
        applyStartAndPlay()
      } else {
        video.addEventListener('loadedmetadata', applyStartAndPlay, { once: true })
      }

      return () => {
        video.removeEventListener('loadedmetadata', applyStartAndPlay)
      }
    }

    if (isWebOS() && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = hlsUrl
      video.currentTime = 0
      if (!shouldPlay) return
      const playWhenReady = () => {
        video.play().catch(() => {})
      }
      if (video.readyState >= 3) {
        playWhenReady()
        return
      }
      video.addEventListener('canplay', playWhenReady, { once: true })
      return () => {
        video.removeEventListener('canplay', playWhenReady)
      }
    } else if (Hls.isSupported()) {
      console.log('HLS.js mode on.')
      if (hlsRef.current) {
        hlsRef.current.stopLoad()
        hlsRef.current.detachMedia()
        hlsRef.current.destroy()
        hlsRef.current = null
      }

      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        startPosition: -1,
        backBufferLength: 90,
        maxBufferSize: 150 * 1000 * 1000,
        maxBufferHole: 1.5,
        nudgeMaxRetry: 15,
      })
      hlsRef.current = hls

      hls.on(Hls.Events.ERROR, (_event, data) => {
        console.error('[HLS Error]', data)
        if (
          data.fatal &&
          (data.details === Hls.ErrorDetails.BUFFER_ADD_CODEC_ERROR ||
            data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR ||
            data.details === Hls.ErrorDetails.BUFFER_APPENDING_ERROR)
        ) {
          setPlaybackError({
            title: 'Unsupported Media Format',
            message: 'The audio or video codec in this media stream is not supported by your browser or device.',
            details: data.details,
          })
          sendPlaybackActivity('playback_error', `HLS ${data.type}: ${data.details}`)
          return
        }

        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              hls.startLoad(video.currentTime)
              break
            case Hls.ErrorTypes.MEDIA_ERROR:
              hls.recoverMediaError()
              break
            default:
              setPlaybackError({
                title: 'Playback Failed',
                message: 'An unrecoverable error occurred while streaming this media.',
                details: data.details,
              })
              sendPlaybackActivity('playback_error', `HLS ${data.type}: ${data.details}`)
              if (isSeekingRef.current) {
                isSeekingRef.current = false
                setIsSeeking(false)
                pendingSeekTargetRef.current = null
                wasPlayingBeforeSeekRef.current = false
              }
              break
          }
        }
      })

      hls.loadSource(hlsUrl)
      hls.attachMedia(video)

      hls.on(Hls.Events.FRAG_LOADING, () => {
        setIsBackgroundBuffering(true)
      })
      hls.on(Hls.Events.FRAG_LOADED, () => {
        setIsBackgroundBuffering(false)
      })

      hls.once(Hls.Events.MANIFEST_PARSED, () => {
        if (shouldPlay) {
          video.play().catch(() => {})
        }
      })
    } else {
      video.src = hlsUrl
      video.currentTime = 0
      if (shouldPlay) {
        video.play().catch(() => {})
      }
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.stopLoad()
        hlsRef.current.detachMedia()
        hlsRef.current.destroy()
        hlsRef.current = null
      }
    }
  }, [hlsUrl, isDirectStream])
}
