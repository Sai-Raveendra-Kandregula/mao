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

type PlaySearchParams = {
  mediaId?: number
  audio?: number
  sub?: number
}

export const Route = createFileRoute('/library/title/$id/play')({
  validateSearch: (search: Record<string, unknown>): PlaySearchParams => {
    return {
      mediaId: search.mediaId !== undefined && search.mediaId !== '' ? Number(search.mediaId) : undefined,
      audio: search.audio !== undefined && search.audio !== '' ? Number(search.audio) : undefined,
      sub: search.sub !== undefined && search.sub !== '' ? Number(search.sub) : undefined,
    }
  },
  component: RouteComponent,
})

function formatTime(seconds: number): string {
  if (!seconds || isNaN(seconds) || seconds < 0) return '00:00:00'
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

  const [mouseMoved, setMouseMoved] = useState(true)
  const [mouseMoveCounter, setMouseMoveCounter] = useState(0)

  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState((movieInfo.data?.runtime || 0) * 60)
  const [isSeeking, setIsSeeking] = useState(false)
  const [seekValue, setSeekValue] = useState(0)
  const [isMuted, setIsMuted] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const [audioDialogOpen, setAudioDialogOpen] = useState(false)
  const [subtitleDialogOpen, setSubtitleDialogOpen] = useState(false)
  const [versionDialogOpen, setVersionDialogOpen] = useState(false)
  const isDialogOpen = audioDialogOpen || subtitleDialogOpen || versionDialogOpen

  // Derived selection state: media file ID and track IDs
  const mediaFiles = movieInfo.data?.media_files || []
  const activeMediaFile = (search.mediaId ? mediaFiles.find((m) => m.id === search.mediaId) : undefined) || mediaFiles[0]
  const selectedMediaId = activeMediaFile?.id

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
    if (movieInfo.data?.runtime && (!duration || duration === 0)) {
      setDuration(movieInfo.data.runtime * 60)
    }
  }, [movieInfo.data?.runtime, duration])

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
      videoRef.current.play().catch(() => {})
    } else {
      videoRef.current.pause()
    }
  }

  const toggleFullscreen = () => {
    if (!containerRef.current) return
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {})
    } else {
      document.exitFullscreen().catch(() => {})
    }
  }

  const toggleMute = () => {
    if (!videoRef.current) return
    videoRef.current.muted = !videoRef.current.muted
    setIsMuted(videoRef.current.muted)
  }

  const applyAudioTrack = (video: HTMLVideoElement | null, trackId: number | undefined) => {
    if (!video) return
    const audioTracks = (video as any).audioTracks
    if (!audioTracks || audioTracks.length === 0) return

    const targetIndex = activeMediaFile?.audio_codec?.findIndex((a) => a.id === trackId) ?? 0
    const targetAudio = activeMediaFile?.audio_codec?.find((a) => a.id === trackId)

    let matched = false
    for (let i = 0; i < audioTracks.length; i++) {
      const t = audioTracks[i]
      const isMatch =
        (trackId !== undefined && t.id === String(trackId)) ||
        (targetIndex !== -1 && i === targetIndex) ||
        (targetAudio?.language && t.language === targetAudio.language && audioTracks.length === activeMediaFile?.audio_codec?.length)

      t.enabled = isMatch
      if (isMatch) matched = true
    }

    if (!matched && audioTracks.length > 0) {
      audioTracks[0].enabled = true
    }
  }

  const applySubtitleTrack = (video: HTMLVideoElement | null, trackId: number | undefined) => {
    if (!video) return
    const textTracks = video.textTracks
    if (!textTracks || textTracks.length === 0) return

    if (trackId === undefined) {
      for (let i = 0; i < textTracks.length; i++) {
        if (textTracks[i].kind === 'subtitles' || textTracks[i].kind === 'captions') {
          textTracks[i].mode = 'disabled'
        }
      }
      return
    }

    const targetIndex = activeMediaFile?.subtitle_tracks?.findIndex((s) => s.id === trackId) ?? -1
    const targetSub = activeMediaFile?.subtitle_tracks?.find((s) => s.id === trackId)

    for (let i = 0; i < textTracks.length; i++) {
      const t = textTracks[i]
      if (t.kind === 'subtitles' || t.kind === 'captions') {
        const isMatch =
          t.id === String(trackId) ||
          (targetIndex !== -1 && i === targetIndex) ||
          (targetSub?.language && t.language === targetSub.language && textTracks.length === activeMediaFile?.subtitle_tracks?.length)

        t.mode = isMatch ? 'showing' : 'disabled'
      }
    }
  }

  // Apply track selections whenever selected IDs, active media file, or metadata changes
  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    const apply = () => {
      applyAudioTrack(video, selectedAudioTrackId)
      applySubtitleTrack(video, selectedSubTrackId)
    }

    apply()

    video.addEventListener('loadedmetadata', apply)
    video.addEventListener('loadeddata', apply)
    video.addEventListener('canplay', apply)

    const textTracks = video.textTracks
    if (textTracks) {
      textTracks.addEventListener('addtrack', apply)
      textTracks.addEventListener('change', apply)
    }

    const audioTracks = (video as any).audioTracks
    if (audioTracks) {
      audioTracks.addEventListener?.('addtrack', apply)
      audioTracks.addEventListener?.('change', apply)
    }

    return () => {
      video.removeEventListener('loadedmetadata', apply)
      video.removeEventListener('loadeddata', apply)
      video.removeEventListener('canplay', apply)
      if (textTracks) {
        textTracks.removeEventListener('addtrack', apply)
        textTracks.removeEventListener('change', apply)
      }
      if (audioTracks) {
        audioTracks.removeEventListener?.('addtrack', apply)
        audioTracks.removeEventListener?.('change', apply)
      }
    }
  }, [selectedAudioTrackId, selectedSubTrackId, activeMediaFile])

  const handleSelectAudio = (trackId: number) => {
    navigate({
      search: (prev) => ({
        ...prev,
        mediaId: selectedMediaId,
        audio: trackId,
      }),
      replace: true,
    })
    setAudioDialogOpen(false)
    applyAudioTrack(videoRef.current, trackId)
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

      if (e.key === ' ' || e.key === 'k') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        if (videoRef.current) {
          videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10)
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        if (videoRef.current) {
          videoRef.current.currentTime = Math.min(duration, videoRef.current.currentTime + 10)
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
  }, [duration, isPlaying, isDialogOpen])

  const streamUrl = activeMediaFile?.stream_url || (movieInfo.data?.id ? `/api/movies/${movieInfo.data.id}/stream` : undefined)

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
        src={streamUrl}
        className="w-full h-full object-contain"
        autoPlay
        playsInline
        onClick={togglePlay}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={() => {
          if (!isSeeking && videoRef.current) {
            setCurrentTime(videoRef.current.currentTime)
          }
        }}
        onLoadedMetadata={() => {
          if (videoRef.current && videoRef.current.duration) {
            setDuration(videoRef.current.duration)
          }
        }}
        onDurationChange={() => {
          if (videoRef.current && !isNaN(videoRef.current.duration) && videoRef.current.duration > 0) {
            setDuration(videoRef.current.duration)
          }
        }}
      />

      <div
        className={cn(
          'fixed inset-0 pointer-events-none transition-opacity duration-300',
          mouseMoved ? 'opacity-100' : 'opacity-0'
        )}
      >
        <div className="fixed w-full h-[35vh] top-0 bg-linear-to-b from-black/80 to-transparent py-10 px-16 pointer-events-auto">
          <div className="flex items-center justify-between gap-6">
            <div className="flex items-center justify-start gap-4">
              <LinkButton size="icon-lg" variant="ghost" to="..">
                <ArrowLeft />
              </LinkButton>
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
                value={[isSeeking ? seekValue : currentTime]}
                max={duration > 0 ? duration : ((movieInfo.data?.runtime || 0) * 60) || 100}
                onValueChange={(val) => {
                  const v = Array.isArray(val) ? val[0] : val
                  setIsSeeking(true)
                  setSeekValue(v)
                }}
                onValueCommitted={(val) => {
                  const v = Array.isArray(val) ? val[0] : val
                  if (videoRef.current) {
                    videoRef.current.currentTime = v
                  }
                  setIsSeeking(false)
                }}
              />
              <span className="font-mono tabular-nums text-sm whitespace-nowrap min-w-32 text-right">
                {formatTime(isSeeking ? seekValue : currentTime)} / {formatTime(duration)}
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
      </div>
    </div>
  )
}
