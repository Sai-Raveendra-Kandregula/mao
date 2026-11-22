import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useHeaderContext } from '../../../../context/header'
import { useEffect, useRef, useState } from 'react'
import { useTitleContext } from '../../../../context/title'
import { Button } from '#components/ui/button'
import { ArrowLeft, Check, Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { LinkButton } from '#components/linkbutton'
import { cn } from 'cn'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '#components/ui/dialog'
import { Slider } from '#components/ui/slider'
import Hls from 'hls.js'
import { AnimatePresence, motion } from 'motion/react'
import { isWebOS } from '#lib/platform'

type PlaySearchParams = {
  mediaId?: number
  audio?: number
  sub?: number
  t?: number
}

export const Route = createFileRoute('/library/title/$id/play')({
  validateSearch: (search: Record<string, unknown>): PlaySearchParams => {
    return {
      mediaId: search.mediaId !== undefined && search.mediaId !== '' ? Number(search.mediaId) : undefined,
      audio: search.audio !== undefined && search.audio !== '' ? Number(search.audio) : undefined,
      sub: search.sub !== undefined && search.sub !== '' ? Number(search.sub) : undefined,
      t: search.t !== undefined && search.t !== '' ? Number(search.t) : undefined,
    }
  },
  component: RouteComponent,
})

function formatTime(seconds: number): string {
  if (!seconds || !isFinite(seconds) || isNaN(seconds) || seconds < 0) return '00:00:00'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

function RouteComponent() {
  const { setType } = useHeaderContext()
  const { movieInfo } = useTitleContext()

  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })

  const containerRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const hlsRef = useRef<Hls | null>(null)
  const isPlayingRef = useRef(false)
  const seekDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isSeekingRef = useRef(false)
  const pendingSeekTargetRef = useRef<number | null>(null)
  const seekSafetyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [mouseMoved, setMouseMoved] = useState(true)
  const [mouseMoveCounter, setMouseMoveCounter] = useState(0)

  const [isPlaying, setIsPlaying] = useState(false)
  const [streamStartTime, setStreamStartTime] = useState<number>(search.t || 0)
  const [currentTime, setCurrentTime] = useState(0)
  const [isSeeking, setIsSeeking] = useState(false)
  const [seekValue, setSeekValue] = useState(0)
  const [isMuted, setIsMuted] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const [audioDialogOpen, setAudioDialogOpen] = useState(false)
  const [subtitleDialogOpen, setSubtitleDialogOpen] = useState(false)
  const [versionDialogOpen, setVersionDialogOpen] = useState(false)
  const isDialogOpen = audioDialogOpen || subtitleDialogOpen || versionDialogOpen

  // Keep isPlayingRef in sync with isPlaying
  useEffect(() => {
    isPlayingRef.current = isPlaying
  }, [isPlaying])

  // Derived selection state: media file ID and track IDs
  const mediaFiles = movieInfo.data?.media_files || []
  const activeMediaFile = (search.mediaId ? mediaFiles.find((m) => m.id === search.mediaId) : undefined) || mediaFiles[0]
  const selectedMediaId = activeMediaFile?.id

  // Duration handling: prefer media_file duration_seconds, fallback to movie runtime in seconds
  const fallbackDuration = (activeMediaFile as any)?.duration_seconds || ((movieInfo.data?.runtime || 0) * 60) || 0
  const [duration, setDuration] = useState<number>(fallbackDuration)
  const effectiveDuration = fallbackDuration > 0 ? fallbackDuration : (isFinite(duration) && duration > 0 ? duration : 0)

  // Actual current movie playback timestamp
  const currentMovieTime = Math.min(effectiveDuration > 0 ? effectiveDuration : Infinity, streamStartTime + currentTime)

  const selectedAudioTrackId = search.audio !== undefined
    ? search.audio
    : activeMediaFile?.audio_codec?.[0]?.id

  const selectedSubTrackId = search.sub

  const selectedAudio = activeMediaFile?.audio_codec?.find((a) => a.id === selectedAudioTrackId) || activeMediaFile?.audio_codec?.[0]
  const selectedSubtitle = activeMediaFile?.subtitle_tracks?.find((s) => s.id === selectedSubTrackId)

  // Sync initial mediaId and audio into URL params if missing
  useEffect(() => {
    if (!activeMediaFile) return
    const defaultAudioId = activeMediaFile.audio_codec?.[0]?.id
    const needsMediaId = search.mediaId === undefined && activeMediaFile.id !== undefined
    const needsAudio = search.audio === undefined && defaultAudioId !== undefined

    if (needsMediaId || needsAudio) {
      navigate({
        search: (prev) => ({
          ...prev,
          mediaId: prev.mediaId ?? activeMediaFile.id,
          audio: prev.audio ?? defaultAudioId,
        }),
        replace: true,
      })
    }
  }, [activeMediaFile, search.mediaId, search.audio, navigate])

  useEffect(() => {
    if (fallbackDuration > 0 && (!duration || !isFinite(duration) || duration === 0)) {
      setDuration(fallbackDuration)
    }
  }, [fallbackDuration, duration])

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement)
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  useEffect(() => {
    setType('hidden')
    return () => {
      setType()
    }
  }, [setType])

  useEffect(() => {
    if (!isPlaying || isDialogOpen) {
      setMouseMoved(true)
      return
    }
    const timerId = setTimeout(() => {
      setMouseMoved(false)
    }, 4000)

    return () => {
      clearTimeout(timerId)
    }
  }, [mouseMoved, mouseMoveCounter, isPlaying, isDialogOpen])

  const togglePlay = () => {
    if (!videoRef.current) return
    if (videoRef.current.paused) {
      videoRef.current.play().catch(() => { })
    } else {
      videoRef.current.pause()
    }
  }

  const toggleFullscreen = () => {
    if (!containerRef.current) return
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => { })
    } else {
      document.exitFullscreen().catch(() => { })
    }
  }

  const toggleMute = () => {
    if (!videoRef.current) return
    videoRef.current.muted = !videoRef.current.muted
    setIsMuted(videoRef.current.muted)
  }

  const handleBack = () => {
    navigate({ to: '..' })
  }

  const applySubtitleTrack = (video: HTMLVideoElement | null, trackId: number | undefined) => {
    if (!video) return
    const textTracks = video.textTracks
    if (!textTracks || textTracks.length === 0) return

    for (let i = 0; i < textTracks.length; i++) {
      const t = textTracks[i]
      if (t.kind === 'subtitles' || t.kind === 'captions') {
        const trackSub = activeMediaFile?.subtitle_tracks?.[i]
        const isMatch = trackId !== undefined && (trackSub?.id === trackId || t.label === trackSub?.track_name)
        t.mode = isMatch ? 'showing' : 'disabled'
      }
    }
  }

  // Apply subtitle track mode when selection changes or metadata loads
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const apply = () => {
      applySubtitleTrack(video, selectedSubTrackId)
    }

    apply()
    video.addEventListener('loadedmetadata', apply)
    const textTracks = video.textTracks
    if (textTracks) {
      textTracks.addEventListener('addtrack', apply)
      textTracks.addEventListener('change', apply)
    }

    return () => {
      video.removeEventListener('loadedmetadata', apply)
      if (textTracks) {
        textTracks.removeEventListener('addtrack', apply)
        textTracks.removeEventListener('change', apply)
      }
    }
  }, [selectedSubTrackId, activeMediaFile])

  // Construct HLS stream URL with selected audio track and start offset
  const hlsUrl = (() => {
    const params = new URLSearchParams()
    if (selectedAudioTrackId !== undefined) {
      params.set('audio', selectedAudioTrackId.toString())
    }
    if (streamStartTime > 0) {
      params.set('start', Math.floor(streamStartTime).toString())
    }
    const query = params.toString() ? `?${params.toString()}` : ''

    if (activeMediaFile?.id) {
      return `/api/media/${activeMediaFile.id}/hls/master.m3u8${query}`
    }
    if (movieInfo.data?.id) {
      return `/api/movies/${movieInfo.data.id}/hls/master.m3u8${query}`
    }
    return undefined
  })()

  // Attach HLS stream to video element (native on webOS/Safari, Hls.js on desktop Chrome/Firefox)
  useEffect(() => {
    const video = videoRef.current
    if (!video || !hlsUrl) return

    const shouldPlay = isPlayingRef.current

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      // Native HLS: webOS TV, Safari
      video.src = hlsUrl
      video.currentTime = 0
      if (shouldPlay) {
        video.play().catch(() => { })
      }
    } else if (Hls.isSupported()) {
      // Hls.js: Chrome, Firefox, Edge
      if (hlsRef.current) {
        hlsRef.current.stopLoad()
        hlsRef.current.detachMedia()
        hlsRef.current.destroy()
        hlsRef.current = null
      }

      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        startPosition: 0,
        backBufferLength: 90,
        maxBufferHole: 0.5,
        nudgeOffset: 0.1,
        nudgeMaxRetry: 10,
      })
      hlsRef.current = hls

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              hls.startLoad()
              break
            case Hls.ErrorTypes.MEDIA_ERROR:
              hls.recoverMediaError()
              break
            default:
              if (isSeekingRef.current) {
                isSeekingRef.current = false
                setIsSeeking(false)
                pendingSeekTargetRef.current = null
              }
              break
          }
        }
      })

      hls.loadSource(hlsUrl)
      hls.attachMedia(video)

      hls.once(Hls.Events.MANIFEST_PARSED, () => {
        video.currentTime = 0
        if (shouldPlay) {
          video.play().catch(() => { })
        }
      })
    } else {
      video.src = hlsUrl
      video.currentTime = 0
      if (shouldPlay) {
        video.play().catch(() => { })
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
  }, [hlsUrl])

  const seekTo = (targetSeconds: number) => {
    if (seekDebounceTimerRef.current) {
      clearTimeout(seekDebounceTimerRef.current)
      seekDebounceTimerRef.current = null
    }

    const video = videoRef.current
    if (!video) return

    const clampedTarget = Math.max(0, Math.min(effectiveDuration > 0 ? effectiveDuration : 999999, targetSeconds))

    // Lock seeking state until playback of new position actually starts
    setIsSeeking(true)
    isSeekingRef.current = true
    setSeekValue(clampedTarget)
    pendingSeekTargetRef.current = clampedTarget

    if (seekSafetyTimeoutRef.current) {
      clearTimeout(seekSafetyTimeoutRef.current)
    }
    seekSafetyTimeoutRef.current = setTimeout(() => {
      if (isSeekingRef.current) {
        isSeekingRef.current = false
        setIsSeeking(false)
        pendingSeekTargetRef.current = null
      }
    }, 10000)

    const localTarget = clampedTarget - streamStartTime

    // Check if target is within current buffered ranges
    let isBuffered = false
    if (localTarget >= 0 && video.buffered.length > 0) {
      for (let i = 0; i < video.buffered.length; i++) {
        if (localTarget >= video.buffered.start(i) && localTarget <= video.buffered.end(i) - 0.5) {
          isBuffered = true
          break
        }
      }
    }

    if (isBuffered) {
      video.currentTime = localTarget
      setCurrentTime(localTarget)
      isSeekingRef.current = false
      setIsSeeking(false)
      pendingSeekTargetRef.current = null
    } else {
      const startSec = Math.floor(clampedTarget)
      if (video) {
        video.currentTime = 0
      }
      setStreamStartTime(startSec)
      setCurrentTime(0)
    }
  }

  const seekRelative = (delta: number) => {
    setMouseMoved(true)
    const currentPos = isSeekingRef.current ? seekValue : currentMovieTime
    const nextPos = Math.max(0, Math.min(effectiveDuration > 0 ? effectiveDuration : 999999, currentPos + delta))
    setIsSeeking(true)
    isSeekingRef.current = true
    setSeekValue(nextPos)

    if (seekDebounceTimerRef.current) {
      clearTimeout(seekDebounceTimerRef.current)
    }
    seekDebounceTimerRef.current = setTimeout(() => {
      seekTo(nextPos)
    }, 350)
  }

  useEffect(() => {
    return () => {
      if (seekDebounceTimerRef.current) {
        clearTimeout(seekDebounceTimerRef.current)
      }
      if (seekSafetyTimeoutRef.current) {
        clearTimeout(seekSafetyTimeoutRef.current)
      }
      if (hlsRef.current) {
        hlsRef.current.destroy()
        hlsRef.current = null
      }
      try {
        fetch('/api/hls/stop', { method: 'POST', keepalive: true }).catch(() => { })
      } catch { }
    }
  }, [])

  const handleSelectAudio = (trackId: number) => {
    const currentPos = Math.floor(currentMovieTime)
    setStreamStartTime(currentPos)
    setCurrentTime(0)
    navigate({
      search: (prev) => ({
        ...prev,
        mediaId: selectedMediaId,
        audio: trackId,
      }),
      replace: true,
    })
    setAudioDialogOpen(false)
  }

  const handleSelectSubtitle = (trackId?: number) => {
    navigate({
      search: (prev) => {
        const next: PlaySearchParams = { ...prev, mediaId: selectedMediaId }
        if (trackId !== undefined) {
          next.sub = trackId
        } else {
          delete next.sub
        }
        return next
      },
      replace: true,
    })
    setSubtitleDialogOpen(false)
    applySubtitleTrack(videoRef.current, trackId)
  }

  const handleSelectMediaFile = (fileId: number) => {
    const file = mediaFiles.find((m) => m.id === fileId)
    const currentPos = Math.floor(currentMovieTime)
    setStreamStartTime(currentPos)
    setCurrentTime(0)
    navigate({
      search: (prev) => ({
        ...prev,
        mediaId: fileId,
        audio: file?.audio_codec?.[0]?.id,
        sub: undefined,
      }),
      replace: true,
    })
    setVersionDialogOpen(false)
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isDialogOpen) return
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return

      const keyCode = e.keyCode

      // WebOS Back button (461) or Escape: exit player and go back
      if (keyCode === 461 || e.key === 'Escape') {
        e.preventDefault()
        handleBack()
        return
      }

      // If user was actively seeking with arrow keys / debounce and presses Enter or Space:
      if (isSeeking && (e.key === 'Enter' || keyCode === 13 || e.key === ' ' || e.key === 'k')) {
        e.preventDefault()
        seekTo(seekValue)
        return
      }

      // Dedicated TV Rewind (412) / FastForward (417)
      if (e.key === 'MediaRewind' || keyCode === 412) {
        e.preventDefault()
        seekRelative(-10)
        return
      }
      if (e.key === 'MediaFastForward' || keyCode === 417) {
        e.preventDefault()
        seekRelative(10)
        return
      }

      // Space, 'k', or MediaPlayPause (179)
      if (e.key === ' ' || e.key === 'k' || e.key === 'MediaPlayPause' || keyCode === 179) {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'MediaPlay' || keyCode === 415) {
        e.preventDefault()
        if (videoRef.current && videoRef.current.paused) {
          videoRef.current.play().catch(() => { })
        }
      } else if (e.key === 'MediaPause' || keyCode === 19) {
        e.preventDefault()
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause()
        }
      } else if (e.key === 'MediaStop' || keyCode === 413) {
        e.preventDefault()
        handleBack()
      } else if (e.key === 'ArrowLeft' || keyCode === 37) {
        const active = document.activeElement
        const isButton = active && active.tagName === 'BUTTON'
        if (!mouseMoved || !isButton) {
          e.preventDefault()
          seekRelative(-10)
        }
      } else if (e.key === 'ArrowRight' || keyCode === 39) {
        const active = document.activeElement
        const isButton = active && active.tagName === 'BUTTON'
        if (!mouseMoved || !isButton) {
          e.preventDefault()
          seekRelative(10)
        }
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        setMouseMoved(true)
      } else if (e.key === 'Enter' || keyCode === 13) {
        if (!mouseMoved) {
          e.preventDefault()
          togglePlay()
        }
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault()
        toggleFullscreen()
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault()
        toggleMute()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [effectiveDuration, isPlaying, isDialogOpen, isSeeking, seekValue, currentMovieTime, mouseMoved])

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative w-screen h-screen bg-black overflow-hidden select-none',
        !mouseMoved && isPlaying && !isDialogOpen ? 'cursor-none' : 'cursor-default'
      )}
      onMouseMove={() => {
        setMouseMoveCounter((v) => v + 1)
        setMouseMoved(true)
      }}
    >
      <video
        ref={videoRef}
        crossOrigin="anonymous"
        className="w-full h-full object-contain"
        autoPlay
        playsInline
        onClick={togglePlay}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onPlaying={() => {
          setIsPlaying(true)
          if (isSeekingRef.current) {
            isSeekingRef.current = false
            setIsSeeking(false)
            pendingSeekTargetRef.current = null
          }
        }}
        onSeeked={() => {
          if (isSeekingRef.current) {
            isSeekingRef.current = false
            setIsSeeking(false)
            pendingSeekTargetRef.current = null
          }
        }}
        onTimeUpdate={() => {
          if (!isSeekingRef.current && videoRef.current) {
            setCurrentTime(videoRef.current.currentTime)
          }
        }}
        onLoadedMetadata={() => {
          if (videoRef.current) {
            const d = videoRef.current.duration
            if (isFinite(d) && d > 0 && fallbackDuration <= 0) {
              setDuration(d)
            }
          }
        }}
        onDurationChange={() => {
          if (videoRef.current) {
            const d = videoRef.current.duration
            if (isFinite(d) && d > 0 && fallbackDuration <= 0) {
              setDuration(d)
            }
          }
        }}
      >
        {activeMediaFile?.id && activeMediaFile.subtitle_tracks?.map((s) => (
          <track
            key={`${s.id}_${Math.floor(streamStartTime)}`}
            kind="subtitles"
            src={`/api/media/${activeMediaFile.id}/subtitles/${s.id}.vtt${streamStartTime > 0 ? `?start=${Math.floor(streamStartTime)}` : ''}`}
            srcLang={s.language || 'en'}
            label={s.track_name || s.language || `Track ${s.id}`}
            default={selectedSubTrackId === s.id}
          />
        ))}
      </video>

      <AnimatePresence>
        {
          mouseMoved &&
          <motion.div
            className={cn(
              'fixed inset-0 pointer-events-none',
            )}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="fixed w-full h-[35vh] top-0 bg-linear-to-b from-black/80 to-transparent py-10 px-16 pointer-events-auto">
              <div className="flex items-center justify-between gap-6">
                <div className="flex items-center justify-start gap-4">
                  {
                    !isWebOS() &&
                    <LinkButton size="icon-lg" variant="ghost" to="..">
                      <ArrowLeft />
                    </LinkButton>
                  }
                  <div>
                    <h1 className="font-bold text-3xl">
                      {movieInfo.data?.title}
                    </h1>
                    {movieInfo.data?.release_date && (
                      <p className="text-sm text-white/60">
                        {new Date(movieInfo.data.release_date).getFullYear()}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="fixed w-full h-[35vh] bottom-0 bg-linear-to-t from-black/80 to-transparent grid grid-rows-[1fr_auto] pointer-events-auto">
              <div className="row-start-2 py-10 px-16 grid grid-rows-[1fr_auto] gap-6">
                <div className="grid grid-cols-[auto_1fr_auto] gap-6 items-center">
                  <Button size="icon-lg" variant="ghost" onClick={togglePlay} title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}>
                    {isPlaying ? <Pause className="fill-current" /> : <Play className="fill-current" />}
                  </Button>
                  <Slider
                    value={[isSeeking ? seekValue : currentMovieTime]}
                    max={effectiveDuration > 0 ? effectiveDuration : 100}
                    onValueChange={(val) => {
                      const v = Array.isArray(val) ? val[0] : val
                      setIsSeeking(true)
                      isSeekingRef.current = true
                      setSeekValue(v)
                    }}
                    onValueCommitted={(val) => {
                      const v = Array.isArray(val) ? val[0] : val
                      seekTo(v)
                    }}
                  />
                  <span className="font-mono tabular-nums text-sm whitespace-nowrap min-w-32 text-right">
                    {formatTime(isSeeking ? seekValue : currentMovieTime)} / {formatTime(effectiveDuration)}
                  </span>
                </div>

                <div className="flex gap-3 items-center justify-center">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleMute}
                    title={isMuted ? 'Unmute (m)' : 'Mute (m)'}
                  >
                    {isMuted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
                  </Button>

                  {mediaFiles.length > 1 && (
                    <Dialog open={versionDialogOpen} onOpenChange={setVersionDialogOpen}>
                      <DialogTrigger
                        render={
                          <Button variant="outline">
                            Version: {activeMediaFile?.resolution_label || activeMediaFile?.resolution || `File #${activeMediaFile?.id}`}
                          </Button>
                        }
                      />
                      <DialogContent container={containerRef} className="max-h-160 min-w-120">
                        <DialogHeader>
                          <DialogTitle>Media File Versions</DialogTitle>
                        </DialogHeader>
                        <div>
                          <div className="w-full grid grid-cols-1 gap-2 pt-3 h-min">
                            {mediaFiles.map((f) => {
                              const isSelected = selectedMediaId === f.id
                              return (
                                <Button
                                  key={f.id}
                                  variant="ghost"
                                  size="list-item"
                                  autoFocus={isSelected}
                                  onClick={() => handleSelectMediaFile(f.id)}
                                  className={'truncate justify-start'}
                                >
                                  <span className='max-w-full truncate inline-flex gap-1 items-center'>
                                    {isSelected && <Check />} {f.resolution_label || f.resolution || 'Original'} - {f.file_name} ({(f.file_size / (1024 * 1024 * 1024)).toFixed(1)} GB)
                                  </span>
                                </Button>
                              )
                            })}
                          </div>
                        </div>
                      </DialogContent>
                    </Dialog>
                  )}

                  <Dialog open={audioDialogOpen} onOpenChange={setAudioDialogOpen}>
                    <DialogTrigger
                      render={
                        <Button>
                          Audio: {selectedAudio?.codec ? `${selectedAudio.codec} ${selectedAudio.channels || ''}`.trim() : 'No Audio Available'}
                        </Button>
                      }
                    />
                    <DialogContent container={containerRef} className="max-h-160 min-w-120">
                      <DialogHeader>
                        <DialogTitle>Audio Tracks</DialogTitle>
                      </DialogHeader>
                      <div>
                        <div className="w-full grid grid-cols-1 gap-2 pt-3 h-min">
                          {activeMediaFile?.audio_codec?.map((a) => {
                            const isSelected = selectedAudioTrackId === a.id
                            return (
                              <Button
                                key={a.id}
                                variant="ghost"
                                size="list-item"
                                autoFocus={isSelected}
                                onClick={() => handleSelectAudio(a.id)}
                              >
                                {isSelected && <Check />} {a.codec} {a.channels}
                              </Button>
                            )
                          })}
                        </div>
                      </div>
                    </DialogContent>
                  </Dialog>

                  <Dialog open={subtitleDialogOpen} onOpenChange={setSubtitleDialogOpen}>
                    <DialogTrigger
                      render={
                        <Button>
                          Subtitles: {selectedSubtitle ? `${selectedSubtitle.track_name || selectedSubtitle.language || selectedSubtitle.format}`.trim() : 'Off'}
                        </Button>
                      }
                    />
                    <DialogContent container={containerRef} className="max-h-160 min-w-120">
                      <DialogHeader>
                        <DialogTitle>Subtitle Tracks</DialogTitle>
                      </DialogHeader>
                      <div>
                        <div className="w-full grid grid-cols-1 gap-2 pt-3 h-min">
                          <Button
                            variant="ghost"
                            size="list-item"
                            autoFocus={selectedSubTrackId === undefined}
                            onClick={() => handleSelectSubtitle(undefined)}
                          >
                            {selectedSubTrackId === undefined && <Check />} Off
                          </Button>
                          {activeMediaFile?.subtitle_tracks?.map((s) => {
                            const isSelected = selectedSubTrackId === s.id
                            return (
                              <Button
                                key={s.id}
                                variant="ghost"
                                size="list-item"
                                autoFocus={isSelected}
                                onClick={() => handleSelectSubtitle(s.id)}
                              >
                                {isSelected && <Check />} {s.track_name || s.language || s.format} {s.is_sdh ? '(SDH)' : ''}
                              </Button>
                            )
                          })}
                        </div>
                      </div>
                    </DialogContent>
                  </Dialog>

                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleFullscreen}
                    title={isFullscreen ? 'Exit Fullscreen (f)' : 'Fullscreen (f)'}
                  >
                    {isFullscreen ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
                  </Button>
                </div>
              </div>
            </div>
          </motion.div>
        }
      </AnimatePresence>
    </div>
  )
}
