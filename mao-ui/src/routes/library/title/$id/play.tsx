import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useHeaderContext } from '../../../../context/header'
import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { useTitleContext } from '../../../../context/title'
import { useAuth } from '../../../../context/auth'
import { useUpdateWatchProgress } from '../../../../api/generated/hooks/useUpdateWatchProgress'
import { getMovieWatchProgressQueryOptions } from '../../../../api/generated/hooks/useGetMovieWatchProgress'
import { Button } from '#components/ui/button'
import { AlertCircle, ArrowLeft, Check, Loader2, Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { LinkButton } from '#components/linkbutton'
import { cn } from 'cn'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '#components/ui/dialog'
import { Slider } from '#components/ui/slider'
import Hls from 'hls.js'
import { AnimatePresence, motion } from 'motion/react'
import { isWebOS } from '#lib/platform'
import { useFocusable, FocusContext, setFocus, doesFocusableExist, getCurrentFocusKey, markNavigatingBack } from '#lib/spatial-navigation'
import { z } from 'zod'

const playSearchSchema = z.object({
  mediaId: z.coerce.number().optional(),
  audio: z.coerce.number().optional(),
  sub: z.coerce.number().optional(),
  from_start: z.coerce.boolean().optional(),
})

export const Route = createFileRoute('/library/title/$id/play')({
  validateSearch: playSearchSchema,
  loader: async ({ params: { id }, context }) => {
    const id_num = parseInt(id, 10)
    const progress = await context.queryClient.ensureQueryData(
      getMovieWatchProgressQueryOptions({ path: { movieId: id_num } })
    ).catch(() => null)
    return { id: id_num, progress }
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

function formatLanguageName(lang?: string | null): string {
  if (!lang) return ''
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'language' })
    return dn.of(lang) || lang
  } catch {
    return lang
  }
}

function AudioTrackDialog({
  open,
  onOpenChange,
  containerRef,
  audioTracks,
  selectedAudioTrackId,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  containerRef: React.RefObject<HTMLDivElement | null>
  audioTracks?: Array<{ id: number; codec?: string | null; channels?: string | null; track_name?: string | null; language?: string | null }>
  selectedAudioTrackId?: number
  onSelect: (id: number) => void
}) {
  const tracks = audioTracks || []
  const initialIndex = Math.max(0, tracks.findIndex((t) => t.id === selectedAudioTrackId))
  const [activeIndex, setActiveIndex] = useState(initialIndex)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (open) {
      const idx = Math.max(0, tracks.findIndex((t) => t.id === selectedAudioTrackId))
      setActiveIndex(idx)
      const timer = setTimeout(() => {
        itemRefs.current[idx]?.focus()
        itemRefs.current[idx]?.scrollIntoView({ block: 'nearest' })
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [open, selectedAudioTrackId, tracks.length])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (e: KeyboardEvent) => {
      const keyCode = e.keyCode

      if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        onOpenChange(false)
        return
      }

      if (keyCode === 40 || e.key === 'ArrowDown' || e.key === 'Down') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        setActiveIndex((prev) => {
          const next = Math.min(tracks.length - 1, prev + 1)
          itemRefs.current[next]?.focus()
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' })
          return next
        })
        return
      }

      if (keyCode === 38 || e.key === 'ArrowUp' || e.key === 'Up') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        setActiveIndex((prev) => {
          const next = Math.max(0, prev - 1)
          itemRefs.current[next]?.focus()
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' })
          return next
        })
        return
      }

      if (keyCode === 13 || keyCode === 28 || e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        if (tracks[activeIndex]) {
          onSelect(tracks[activeIndex].id)
        }
        return
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, activeIndex, tracks, onSelect, onOpenChange])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent container={containerRef} className="max-h-160 min-w-120">
        <DialogHeader>
          <DialogTitle>Audio Tracks</DialogTitle>
        </DialogHeader>
        <div>
          <div className="w-full grid grid-cols-1 gap-2 pt-3 h-min">
            {tracks.map((a, idx) => {
              const isSelected = selectedAudioTrackId === a.id
              const isFocused = activeIndex === idx
              const lang = formatLanguageName(a.language)
              const label = a.track_name || [lang, a.codec, a.channels].filter(Boolean).join(' ') || `Track ${a.id}`
              return (
                <Button
                  key={a.id}
                  ref={(el) => { itemRefs.current[idx] = el }}
                  variant="ghost"
                  size="list-item"
                  onClick={() => onSelect(a.id)}
                  className={cn(
                    'cursor-pointer transition-all justify-start',
                    isFocused && 'ring-2 ring-white scale-102 bg-white/20 text-white font-semibold'
                  )}
                >
                  {isSelected && <Check className="mr-2" />} {label}
                </Button>
              )
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function SubtitleTrackDialog({
  open,
  onOpenChange,
  containerRef,
  subtitleTracks,
  selectedSubTrackId,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  containerRef: React.RefObject<HTMLDivElement | null>
  subtitleTracks?: Array<{ id: number; track_name?: string | null; language?: string | null; format?: string | null; is_sdh?: boolean | null }>
  selectedSubTrackId?: number
  onSelect: (id?: number) => void
}) {
  const tracks = subtitleTracks || []
  const totalCount = tracks.length + 1
  const initialIndex = selectedSubTrackId === undefined ? 0 : Math.max(0, tracks.findIndex((t) => t.id === selectedSubTrackId) + 1)
  const [activeIndex, setActiveIndex] = useState(initialIndex)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (open) {
      const idx = selectedSubTrackId === undefined ? 0 : Math.max(0, tracks.findIndex((t) => t.id === selectedSubTrackId) + 1)
      setActiveIndex(idx)
      const timer = setTimeout(() => {
        itemRefs.current[idx]?.focus()
        itemRefs.current[idx]?.scrollIntoView({ block: 'nearest' })
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [open, selectedSubTrackId, tracks.length])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (e: KeyboardEvent) => {
      const keyCode = e.keyCode

      if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        onOpenChange(false)
        return
      }

      if (keyCode === 40 || e.key === 'ArrowDown' || e.key === 'Down') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        setActiveIndex((prev) => {
          const next = Math.min(totalCount - 1, prev + 1)
          itemRefs.current[next]?.focus()
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' })
          return next
        })
        return
      }

      if (keyCode === 38 || e.key === 'ArrowUp' || e.key === 'Up') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        setActiveIndex((prev) => {
          const next = Math.max(0, prev - 1)
          itemRefs.current[next]?.focus()
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' })
          return next
        })
        return
      }

      if (keyCode === 13 || keyCode === 28 || e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        if (activeIndex === 0) {
          onSelect(undefined)
        } else if (tracks[activeIndex - 1]) {
          onSelect(tracks[activeIndex - 1].id)
        }
        return
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, activeIndex, tracks, totalCount, onSelect, onOpenChange])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent container={containerRef} className="max-h-160 min-w-120">
        <DialogHeader>
          <DialogTitle>Subtitle Tracks</DialogTitle>
        </DialogHeader>
        <div>
          <div className="w-full grid grid-cols-1 gap-2 pt-3 h-min">
            <Button
              ref={(el) => { itemRefs.current[0] = el }}
              variant="ghost"
              size="list-item"
              onClick={() => onSelect(undefined)}
              className={cn(
                'cursor-pointer transition-all justify-start',
                activeIndex === 0 && 'ring-2 ring-white scale-102 bg-white/20 text-white font-semibold'
              )}
            >
              {selectedSubTrackId === undefined && <Check className="mr-2" />} Off
            </Button>
            {tracks.map((s, idx) => {
              const itemIndex = idx + 1
              const isSelected = selectedSubTrackId === s.id
              const isFocused = activeIndex === itemIndex
              const lang = formatLanguageName(s.language)
              const label = s.track_name || [lang, s.format].filter(Boolean).join(' ') || `Track ${s.id}`
              return (
                <Button
                  key={s.id}
                  ref={(el) => { itemRefs.current[itemIndex] = el }}
                  variant="ghost"
                  size="list-item"
                  onClick={() => onSelect(s.id)}
                  className={cn(
                    'cursor-pointer transition-all justify-start',
                    isFocused && 'ring-2 ring-white scale-102 bg-white/20 text-white font-semibold'
                  )}
                >
                  {isSelected && <Check className="mr-2" />} {label} {s.is_sdh ? '(SDH)' : ''}
                </Button>
              )
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function VersionDialog({
  open,
  onOpenChange,
  containerRef,
  mediaFiles,
  selectedMediaId,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  containerRef: React.RefObject<HTMLDivElement | null>
  mediaFiles: Array<any>
  selectedMediaId?: number
  onSelect: (id: number) => void
}) {
  const initialIndex = Math.max(0, mediaFiles.findIndex((f) => f.id === selectedMediaId))
  const [activeIndex, setActiveIndex] = useState(initialIndex)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (open) {
      const idx = Math.max(0, mediaFiles.findIndex((f) => f.id === selectedMediaId))
      setActiveIndex(idx)
      const timer = setTimeout(() => {
        itemRefs.current[idx]?.focus()
        itemRefs.current[idx]?.scrollIntoView({ block: 'nearest' })
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [open, selectedMediaId, mediaFiles.length])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (e: KeyboardEvent) => {
      const keyCode = e.keyCode

      if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        onOpenChange(false)
        return
      }

      if (keyCode === 40 || e.key === 'ArrowDown' || e.key === 'Down') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        setActiveIndex((prev) => {
          const next = Math.min(mediaFiles.length - 1, prev + 1)
          itemRefs.current[next]?.focus()
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' })
          return next
        })
        return
      }

      if (keyCode === 38 || e.key === 'ArrowUp' || e.key === 'Up') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        setActiveIndex((prev) => {
          const next = Math.max(0, prev - 1)
          itemRefs.current[next]?.focus()
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' })
          return next
        })
        return
      }

      if (keyCode === 13 || keyCode === 28 || e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        if (mediaFiles[activeIndex]) {
          onSelect(mediaFiles[activeIndex].id)
        }
        return
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, activeIndex, mediaFiles, onSelect, onOpenChange])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent container={containerRef} className="max-h-160 min-w-120">
        <DialogHeader>
          <DialogTitle>Media File Versions</DialogTitle>
        </DialogHeader>
        <div>
          <div className="w-full grid grid-cols-1 gap-2 pt-3 h-min">
            {mediaFiles.map((f, idx) => {
              const isSelected = selectedMediaId === f.id
              const isFocused = activeIndex === idx
              return (
                <Button
                  key={f.id}
                  ref={(el) => { itemRefs.current[idx] = el }}
                  variant="ghost"
                  size="list-item"
                  onClick={() => onSelect(f.id)}
                  className={cn(
                    'cursor-pointer transition-all justify-start truncate',
                    isFocused && 'ring-2 ring-white scale-102 bg-white/20 text-white font-semibold'
                  )}
                >
                  <span className="max-w-full truncate inline-flex gap-1 items-center">
                    {isSelected && <Check className="mr-2" />} {f.resolution_label || f.resolution || 'Original'} - {f.file_name} ({(f.file_size / (1024 * 1024 * 1024)).toFixed(1)} GB)
                  </span>
                </Button>
              )
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function RouteComponent() {
  const { setType } = useHeaderContext()
  const { movieInfo } = useTitleContext()

  const params = Route.useParams()
  const search = Route.useSearch()
  const { progress: savedProgress } = Route.useLoaderData()
  const navigate = useNavigate({ from: Route.fullPath })

  const containerRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const hlsRef = useRef<Hls | null>(null)
  const isPlayingRef = useRef(false)
  const isInitialLoadRef = useRef(true)
  const wasPlayingBeforeSeekRef = useRef(false)
  const seekDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isSeekingRef = useRef(false)
  const pendingSeekTargetRef = useRef<number | null>(null)
  const seekSafetyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [mouseMoved, setMouseMoved] = useState(true)

  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [isSeeking, setIsSeeking] = useState(false)
  const [seekValue, setSeekValue] = useState(0)
  const [isMuted, setIsMuted] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const hasUserPausedRef = useRef(false)
  const [isBuffering, setIsBuffering] = useState(true)
  const [isPlaybackRunning, setIsPlaybackRunning] = useState(false)
  const [isBackgroundBuffering, setIsBackgroundBuffering] = useState(false)
  const [playbackError, setPlaybackError] = useState<{ title: string; message: string; details?: string } | null>(null)
  const progressTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isWaitingOnData = (isBuffering || isSeeking) && !hasUserPausedRef.current && !playbackError
  const showCenterBuffering = isWaitingOnData && !isPlaybackRunning
  const showTopRightBuffering = isPlaybackRunning && (isBuffering || isBackgroundBuffering)

  const auth = useAuth()
  const token = auth?.token ?? (typeof window !== 'undefined' ? localStorage.getItem('mao_token') : null)

  const initialStartTime = search.from_start
    ? 0
    : (savedProgress && !savedProgress.completed && savedProgress.position_seconds > 0)
    ? savedProgress.position_seconds
    : 0
  const [streamStartTime, setStreamStartTime] = useState<number>(initialStartTime)

  useEffect(() => {
    if (search.from_start) {
      navigate({
        search: (prev) => ({
          ...prev,
          from_start: false,
        }),
        replace: true,
      })
    }
  }, [search.from_start, navigate])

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

  const selectedAudioTrackId = search.audio !== undefined
    ? search.audio
    : (savedProgress?.audio_track_id ?? activeMediaFile?.audio_codec?.[0]?.id)

  const [selectedSubTrackId, setSelectedSubTrackId] = useState<number | undefined>(() => {
    if (search.sub !== undefined) {
      return search.sub <= 0 ? undefined : search.sub
    }
    return (savedProgress?.subtitle_track_id !== null && savedProgress?.subtitle_track_id !== undefined)
      ? savedProgress.subtitle_track_id
      : undefined
  })

  useEffect(() => {
    if (search.sub !== undefined) {
      setSelectedSubTrackId(search.sub <= 0 ? undefined : search.sub)
    }
  }, [search.sub])

  const selectedAudioTrackIdRef = useRef(selectedAudioTrackId)
  selectedAudioTrackIdRef.current = selectedAudioTrackId
  const selectedSubTrackIdRef = useRef(selectedSubTrackId)
  selectedSubTrackIdRef.current = selectedSubTrackId

  // Duration handling: prefer media_file duration_seconds, fallback to movie runtime in seconds
  const fallbackDuration = (activeMediaFile as any)?.duration_seconds || ((movieInfo.data?.runtime || 0) * 60) || 0
  const [duration, setDuration] = useState<number>(fallbackDuration)
  const effectiveDuration = fallbackDuration > 0 ? fallbackDuration : (isFinite(duration) && duration > 0 ? duration : 0)

  // Actual current movie playback timestamp
  const currentMovieTime = Math.min(effectiveDuration > 0 ? effectiveDuration : Infinity, streamStartTime + currentTime)

  const queryClient = useQueryClient()
  const updateProgressMutation = useUpdateWatchProgress()
  const lastReportedTimeRef = useRef(0)
  const currentMovieTimeRef = useRef(currentMovieTime)
  currentMovieTimeRef.current = currentMovieTime
  const reportProgressRef = useRef<((pos: number, force?: boolean, audioId?: number | null, subId?: number | null) => void) | null>(null)

  const reportProgress = useCallback(
    (pos: number, force = false, audioId?: number | null, subId?: number | null) => {
      if (!selectedMediaId || effectiveDuration <= 0) return
      const posInt = Math.floor(pos)
      if (!force && Math.abs(posInt - lastReportedTimeRef.current) < 3 && posInt > 0) return
      lastReportedTimeRef.current = posInt

      const audioToReport = audioId !== undefined ? audioId : selectedAudioTrackIdRef.current
      const subToReport = subId !== undefined ? subId : selectedSubTrackIdRef.current

      updateProgressMutation.mutate({
        body: {
          movie_id: Number(params.id),
          media_file_id: selectedMediaId,
          position_seconds: posInt,
          duration_seconds: Math.floor(effectiveDuration),
          audio_track_id: audioToReport ?? null,
          subtitle_track_id: subToReport ?? null,
        },
      })
    },
    [selectedMediaId, effectiveDuration, params.id, updateProgressMutation]
  )
  reportProgressRef.current = reportProgress

  useEffect(() => {
    return () => {
      if (currentMovieTimeRef.current > 0) {
        reportProgressRef.current?.(currentMovieTimeRef.current, true)
      }
      queryClient.invalidateQueries({
        predicate: (query) => {
          const key = query.queryKey?.[0] as any
          return typeof key?.url === 'string' && key.url.startsWith('/api/user/progress')
        },
      })
    }
  }, [queryClient])

  const selectedAudio = activeMediaFile?.audio_codec?.find((a) => a.id === selectedAudioTrackId) || activeMediaFile?.audio_codec?.[0]
  const selectedSubtitle = activeMediaFile?.subtitle_tracks?.find((s) => s.id === selectedSubTrackId)

  // Stream tags for currently selected tracks
  const streamTags = useMemo(() => {
    const tags: string[] = []

    // 1. Video resolution and HDR tags from the active media file
    if (activeMediaFile?.tags && activeMediaFile.tags.length > 0) {
      tags.push(...activeMediaFile.tags)
    }

    // 2. Audio tags from the SELECTED audio track (codec, channels, language)
    if (selectedAudio?.tags && selectedAudio.tags.length > 0) {
      tags.push(...selectedAudio.tags)
    } else if (selectedAudio) {
      if (selectedAudio.codec) tags.push(selectedAudio.codec)
      if (selectedAudio.channels === '7.1' || selectedAudio.channels === '5.1') tags.push(selectedAudio.channels)
      if (selectedAudio.language) tags.push(selectedAudio.language.toUpperCase().slice(0, 3))
    }

    // 3. Subtitle tags from the SELECTED subtitle track (language, SDH, CC)
    if (selectedSubTrackId !== undefined && selectedSubtitle) {
      if (selectedSubtitle.tags && selectedSubtitle.tags.length > 0) {
        tags.push(...selectedSubtitle.tags)
      } else {
        const subLang = selectedSubtitle.language ? selectedSubtitle.language.toUpperCase().slice(0, 3) : ''
        if (subLang) tags.push(`SUB: ${subLang}`)
        if (selectedSubtitle.is_sdh) tags.push('SDH')
      }
    }

    return tags
  }, [activeMediaFile?.tags, selectedAudio, selectedSubtitle, selectedSubTrackId])

  // Sync initial mediaId, audio, and sub into URL params if missing, restoring from savedProgress when available
  const hasRestoredSavedTracksRef = useRef(false)
  useEffect(() => {
    if (hasRestoredSavedTracksRef.current) return
    if (!activeMediaFile) return
    hasRestoredSavedTracksRef.current = true

    const defaultAudioId = (savedProgress?.audio_track_id !== null && savedProgress?.audio_track_id !== undefined)
      ? savedProgress.audio_track_id
      : activeMediaFile.audio_codec?.[0]?.id
    const defaultSubId = (savedProgress?.subtitle_track_id !== null && savedProgress?.subtitle_track_id !== undefined)
      ? savedProgress.subtitle_track_id
      : undefined

    const needsMediaId = search.mediaId === undefined && activeMediaFile.id !== undefined
    const needsAudio = search.audio === undefined && defaultAudioId !== undefined
    const needsSub = search.sub === undefined && defaultSubId !== undefined

    if (needsMediaId || needsAudio || needsSub) {
      navigate({
        search: (prev) => ({
          ...prev,
          mediaId: prev.mediaId ?? activeMediaFile.id,
          audio: prev.audio ?? defaultAudioId,
          ...(prev.sub === undefined && defaultSubId !== undefined ? { sub: defaultSubId } : {}),
        }),
        replace: true,
      })
    }
  }, [activeMediaFile, search.mediaId, search.audio, search.sub, savedProgress, navigate])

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

  const handleBack = useCallback(() => {
    markNavigatingBack()
    if (currentMovieTimeRef.current > 0) {
      reportProgressRef.current?.(currentMovieTimeRef.current, true)
    }
    if (window.history.length > 1) {
      window.history.back()
    } else {
      navigate({ to: '..', replace: true, search: (s: any) => s })
    }
  }, [navigate])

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

  const overlayTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pauseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Overlay inactivity auto-hide handler (starts 4s timer after inactivity; stays open during dialogs/seeking/pause)
  useEffect(() => {
    if (!isPlaying || isDialogOpen || isSeeking) {
      setMouseMoved(true)
      if (overlayTimeoutRef.current) {
        clearTimeout(overlayTimeoutRef.current)
        overlayTimeoutRef.current = null
      }
      return
    }

    const scheduleOverlayHide = () => {
      if (overlayTimeoutRef.current) {
        clearTimeout(overlayTimeoutRef.current)
      }
      overlayTimeoutRef.current = setTimeout(() => {
        setMouseMoved(false)
      }, 4000)
    }

    scheduleOverlayHide()

    // Any mouse movement, focus shift, or key interaction restarts the inactivity countdown
    const onUserActivity = () => {
      setMouseMoved(true)
      scheduleOverlayHide()
    }

    window.addEventListener('mousemove', onUserActivity, { passive: true })
    window.addEventListener('keydown', onUserActivity, { passive: true })
    window.addEventListener('focusin', onUserActivity, { passive: true })
    window.addEventListener('pointerdown', onUserActivity, { passive: true })

    return () => {
      if (overlayTimeoutRef.current) {
        clearTimeout(overlayTimeoutRef.current)
        overlayTimeoutRef.current = null
      }
      window.removeEventListener('mousemove', onUserActivity)
      window.removeEventListener('keydown', onUserActivity)
      window.removeEventListener('focusin', onUserActivity)
      window.removeEventListener('pointerdown', onUserActivity)
    }
  }, [isPlaying, isDialogOpen, isSeeking])

  // Auto-close player after long pause (2:45 idle) before server HLS session reaps (at 3:00)
  useEffect(() => {
    if (isPlaying) {
      if (pauseTimeoutRef.current) {
        clearTimeout(pauseTimeoutRef.current)
        pauseTimeoutRef.current = null
      }
      return
    }

    const schedulePauseTimeout = () => {
      if (pauseTimeoutRef.current) {
        clearTimeout(pauseTimeoutRef.current)
      }
      pauseTimeoutRef.current = setTimeout(() => {
        if (currentMovieTimeRef.current > 0) {
          reportProgressRef.current?.(currentMovieTimeRef.current, true)
        }
        handleBack()
      }, (2 * 60 + 45) * 1000)
    }

    schedulePauseTimeout()

    const onPauseActivity = () => {
      schedulePauseTimeout()
    }

    window.addEventListener('mousemove', onPauseActivity, { passive: true })
    window.addEventListener('keydown', onPauseActivity, { passive: true })
    window.addEventListener('focusin', onPauseActivity, { passive: true })
    window.addEventListener('pointerdown', onPauseActivity, { passive: true })

    return () => {
      if (pauseTimeoutRef.current) {
        clearTimeout(pauseTimeoutRef.current)
        pauseTimeoutRef.current = null
      }
      window.removeEventListener('mousemove', onPauseActivity)
      window.removeEventListener('keydown', onPauseActivity)
      window.removeEventListener('focusin', onPauseActivity)
      window.removeEventListener('pointerdown', onPauseActivity)
    }
  }, [isPlaying, handleBack])

  const applySubtitleTrack = (video: HTMLVideoElement | null, trackId: number | undefined) => {
    if (hlsRef.current) {
      try {
        if (trackId === undefined) {
          hlsRef.current.subtitleTrack = -1
          hlsRef.current.subtitleDisplay = false
        }
      } catch {}
    }
    if (!video) return

    // Explicitly disable track elements on the video node (required by WebKit / WebOS)
    try {
      const trackEls = video.querySelectorAll('track')
      trackEls.forEach((el) => {
        if (trackId === undefined) {
          el.track.mode = 'disabled'
        }
      })
    } catch {}

    const textTracks = video.textTracks
    if (!textTracks || textTracks.length === 0) return

    for (let i = 0; i < textTracks.length; i++) {
      const t = textTracks[i]
      if (trackId === undefined) {
        t.mode = 'disabled'
      } else if (t.kind === 'subtitles' || t.kind === 'captions' || !t.kind) {
        const trackSub = activeMediaFile?.subtitle_tracks?.[i]
        const isMatch = (trackSub && trackSub.id === trackId) ||
          (trackSub && t.label === trackSub.track_name) ||
          (trackSub && t.label === (trackSub.track_name || trackSub.language || `Track ${trackSub.id}`))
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

  // Construct HLS stream URL with selected audio track, subtitle, start offset, and token
  const isReadyToPlay = true
  const hlsUrl = (() => {
    if (!isReadyToPlay) return undefined
    const params = new URLSearchParams()
    if (selectedAudioTrackId !== undefined) {
      params.set('audio', selectedAudioTrackId.toString())
    }
    if (selectedSubTrackId !== undefined) {
      params.set('sub', selectedSubTrackId.toString())
    }
    if (streamStartTime > 0) {
      params.set('start', Math.floor(streamStartTime).toString())
    }
    if (token) {
      params.set('token', token)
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

    const isInitial = isInitialLoadRef.current
    isInitialLoadRef.current = false
    const shouldPlay = isInitial || wasPlayingBeforeSeekRef.current || isPlayingRef.current || !hasUserPausedRef.current

    setIsBuffering(true)
    setIsPlaybackRunning(false)

    if ((isWebOS()) && video.canPlayType('application/vnd.apple.mpegurl')) {
      // Native HLS: webOS TV, Safari
      video.src = hlsUrl
      video.currentTime = 0
      if (shouldPlay) {
        video.play().catch(() => { })
      }
    } else if (Hls.isSupported()) {
      // Hls.js: Chrome, Firefox, Edge
      console.log("HLS.js mode on.")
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
        if (
          data.details === Hls.ErrorDetails.BUFFER_ADD_CODEC_ERROR ||
          data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR ||
          data.details === Hls.ErrorDetails.BUFFER_APPENDING_ERROR
        ) {
          setPlaybackError({
            title: 'Unsupported Media Format',
            message: 'The audio or video codec in this media stream is not supported by your browser or device.',
            details: data.details,
          })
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
        wasPlayingBeforeSeekRef.current = false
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

    const startSec = Math.floor(clampedTarget)
    if (isBuffered || startSec === streamStartTime) {
      video.currentTime = localTarget
      setCurrentTime(localTarget)
      isSeekingRef.current = false
      setIsSeeking(false)
      pendingSeekTargetRef.current = null
      if (wasPlayingBeforeSeekRef.current) {
        video.play().catch(() => { })
        wasPlayingBeforeSeekRef.current = false
      }
    } else {
      if (video) {
        video.currentTime = 0
      }
      setStreamStartTime(startSec)
      setCurrentTime(0)
    }
  }

  const seekRelative = (delta: number) => {
    setMouseMoved(true)
    if (!isSeekingRef.current) {
      const wasPlaying = isPlayingRef.current || (videoRef.current ? !videoRef.current.paused : false)
      wasPlayingBeforeSeekRef.current = wasPlaying
      if (wasPlaying && videoRef.current) {
        videoRef.current.pause()
      }
    }
    const currentPos = isSeekingRef.current ? seekValue : currentMovieTime
    // Ensure base position is aligned to 10s intervals
    const basePos = Math.round(currentPos / 10) * 10
    const nextPos = Math.max(0, Math.min(effectiveDuration > 0 ? effectiveDuration : 999999, basePos + delta))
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

  const togglePlay = () => {
    if (!videoRef.current) return
    if (isSeekingRef.current) {
      seekTo(seekValue)
      hasUserPausedRef.current = false
      videoRef.current.play().catch(() => { })
      return
    }
    if (videoRef.current.paused) {
      hasUserPausedRef.current = false
      videoRef.current.play().catch(() => { })
    } else {
      hasUserPausedRef.current = true
      videoRef.current.pause()
    }
  }

  const playButtonRef = useRef<HTMLButtonElement | null>(null)
  const backButtonRef = useRef<HTMLButtonElement | null>(null)
  const muteButtonRef = useRef<HTMLButtonElement | null>(null)
  const versionButtonRef = useRef<HTMLButtonElement | null>(null)
  const audioButtonRef = useRef<HTMLButtonElement | null>(null)
  const subButtonRef = useRef<HTMLButtonElement | null>(null)
  const fullscreenButtonRef = useRef<HTMLButtonElement | null>(null)

  // Norigin Spatial Navigation setup for TV Mode
  const { ref: playerFocusRef, focusKey: playerFocusKey } = useFocusable({
    focusKey: 'PLAYER_ROOT',
    isFocusBoundary: true,
    saveLastFocusedChild: false,
    trackChildren: true,
    preferredChildFocusKey: 'PLAYER_PLAY_PAUSE',
  })

  const { ref: playFocusRef, focused: playFocused } = useFocusable({
    focusKey: 'PLAYER_PLAY_PAUSE',
    onEnterPress: togglePlay,
    onArrowPress: (direction) => {
      if (direction === 'left') {
        seekRelative(-10)
        return false
      }
      if (direction === 'right') {
        seekRelative(10)
        return false
      }
      if (direction === 'down') {
        if (doesFocusableExist('PLAYER_AUDIO')) {
          setFocus('PLAYER_AUDIO')
        } else if (doesFocusableExist('PLAYER_MUTE')) {
          setFocus('PLAYER_MUTE')
        }
        return false
      }
      if (direction === 'up') {
        if (!isWebOS() && doesFocusableExist('PLAYER_BACK')) {
          setFocus('PLAYER_BACK')
          return false
        }
        return false
      }
      return true
    },
  })

  const { ref: backFocusRef, focused: backFocused } = useFocusable({
    focusKey: 'PLAYER_BACK',
    focusable: !isWebOS(),
    onEnterPress: handleBack,
    onArrowPress: (direction) => {
      if (direction === 'left') {
        seekRelative(-10)
        return false
      }
      if (direction === 'right') {
        seekRelative(10)
        return false
      }
      if (direction === 'down') {
        setFocus('PLAYER_PLAY_PAUSE')
        return false
      }
      return true
    },
  })

  const { ref: muteFocusRef, focused: muteFocused } = useFocusable({
    focusKey: 'PLAYER_MUTE',
    onEnterPress: toggleMute,
    onArrowPress: (direction) => {
      if (direction === 'left') {
        seekRelative(-10)
        return false
      }
      if (direction === 'right') {
        if (mediaFiles.length > 1 && doesFocusableExist('PLAYER_VERSION')) {
          setFocus('PLAYER_VERSION')
        } else if (doesFocusableExist('PLAYER_AUDIO')) {
          setFocus('PLAYER_AUDIO')
        } else if (doesFocusableExist('PLAYER_SUBTITLES')) {
          setFocus('PLAYER_SUBTITLES')
        } else if (doesFocusableExist('PLAYER_FULLSCREEN')) {
          setFocus('PLAYER_FULLSCREEN')
        }
        return false
      }
      if (direction === 'up') {
        setFocus('PLAYER_PLAY_PAUSE')
        return false
      }
      return true
    },
  })

  const { ref: versionFocusRef, focused: versionFocused } = useFocusable({
    focusKey: 'PLAYER_VERSION',
    focusable: mediaFiles.length > 1,
    onEnterPress: () => setVersionDialogOpen(true),
    onArrowPress: (direction) => {
      if (direction === 'left') {
        setFocus('PLAYER_MUTE')
        return false
      }
      if (direction === 'right') {
        if (doesFocusableExist('PLAYER_AUDIO')) {
          setFocus('PLAYER_AUDIO')
        } else if (doesFocusableExist('PLAYER_SUBTITLES')) {
          setFocus('PLAYER_SUBTITLES')
        } else {
          setFocus('PLAYER_FULLSCREEN')
        }
        return false
      }
      if (direction === 'up') {
        setFocus('PLAYER_PLAY_PAUSE')
        return false
      }
      return true
    },
  })

  const { ref: audioFocusRef, focused: audioFocused } = useFocusable({
    focusKey: 'PLAYER_AUDIO',
    onEnterPress: () => setAudioDialogOpen(true),
    onArrowPress: (direction) => {
      if (direction === 'left') {
        if (mediaFiles.length > 1 && doesFocusableExist('PLAYER_VERSION')) {
          setFocus('PLAYER_VERSION')
        } else {
          setFocus('PLAYER_MUTE')
        }
        return false
      }
      if (direction === 'right') {
        if (doesFocusableExist('PLAYER_SUBTITLES')) {
          setFocus('PLAYER_SUBTITLES')
        } else {
          setFocus('PLAYER_FULLSCREEN')
        }
        return false
      }
      if (direction === 'up') {
        setFocus('PLAYER_PLAY_PAUSE')
        return false
      }
      return true
    },
  })

  const { ref: subFocusRef, focused: subFocused } = useFocusable({
    focusKey: 'PLAYER_SUBTITLES',
    onEnterPress: () => setSubtitleDialogOpen(true),
    onArrowPress: (direction) => {
      if (direction === 'left') {
        if (doesFocusableExist('PLAYER_AUDIO')) {
          setFocus('PLAYER_AUDIO')
        } else if (mediaFiles.length > 1 && doesFocusableExist('PLAYER_VERSION')) {
          setFocus('PLAYER_VERSION')
        } else {
          setFocus('PLAYER_MUTE')
        }
        return false
      }
      if (direction === 'right') {
        setFocus('PLAYER_FULLSCREEN')
        return false
      }
      if (direction === 'up') {
        setFocus('PLAYER_PLAY_PAUSE')
        return false
      }
      return true
    },
  })

  const { ref: fullscreenFocusRef, focused: fullscreenFocused } = useFocusable({
    focusKey: 'PLAYER_FULLSCREEN',
    onEnterPress: toggleFullscreen,
    onArrowPress: (direction) => {
      if (direction === 'left') {
        if (doesFocusableExist('PLAYER_SUBTITLES')) {
          setFocus('PLAYER_SUBTITLES')
        } else if (doesFocusableExist('PLAYER_AUDIO')) {
          setFocus('PLAYER_AUDIO')
        } else {
          setFocus('PLAYER_MUTE')
        }
        return false
      }
      if (direction === 'right') {
        seekRelative(10)
        return false
      }
      if (direction === 'up') {
        setFocus('PLAYER_PLAY_PAUSE')
        return false
      }
      return true
    },
  })

  const errorVersionButtonRef = useRef<HTMLButtonElement | null>(null)
  const errorBackButtonRef = useRef<HTMLButtonElement | null>(null)

  const { ref: errorVersionRef, focused: errorVersionFocused } = useFocusable({
    focusKey: 'PLAYER_ERROR_VERSION',
    focusable: !!playbackError && mediaFiles.length > 1,
    onEnterPress: () => setVersionDialogOpen(true),
    onArrowPress: (direction) => {
      if (direction === 'right') {
        setFocus('PLAYER_ERROR_BACK')
        errorBackButtonRef.current?.focus()
        return false
      }
      return true
    },
  })

  const { ref: errorBackRef, focused: errorBackFocused } = useFocusable({
    focusKey: 'PLAYER_ERROR_BACK',
    focusable: !!playbackError,
    onEnterPress: handleBack,
    onArrowPress: (direction) => {
      if (direction === 'left' && mediaFiles.length > 1) {
        setFocus('PLAYER_ERROR_VERSION')
        errorVersionButtonRef.current?.focus()
        return false
      }
      return true
    },
  })

  useEffect(() => {
    if (playbackError) {
      const timer = setTimeout(() => {
        if (mediaFiles.length > 1) {
          setFocus('PLAYER_ERROR_VERSION')
          errorVersionButtonRef.current?.focus()
        } else {
          setFocus('PLAYER_ERROR_BACK')
          errorBackButtonRef.current?.focus()
        }
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [playbackError, mediaFiles.length])

  // Revert focus to Play/Pause when overlay closes due to timeout,
  // and focus Play/Pause when overlay opens
  const prevMouseMovedRef = useRef(false)
  useEffect(() => {
    // 1. When overlay closes due to timeout:
    if (prevMouseMovedRef.current && !mouseMoved) {
      setFocus('PLAYER_PLAY_PAUSE')
      playButtonRef.current?.focus()
    }

    // 2. When overlay becomes visible again:
    if (!prevMouseMovedRef.current && mouseMoved && !isDialogOpen && !playbackError) {
      const timer = setTimeout(() => {
        setFocus('PLAYER_PLAY_PAUSE')
        playButtonRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
    prevMouseMovedRef.current = mouseMoved
  }, [mouseMoved, isDialogOpen, playbackError])

  // Focus Play/Pause on initial mount
  useEffect(() => {
    const timer = setTimeout(() => {
      setFocus('PLAYER_PLAY_PAUSE')
      playButtonRef.current?.focus()
    }, 150)
    return () => clearTimeout(timer)
  }, [])

  // Restore focus to respective trigger button when dialogs close
  const prevAudioOpenRef = useRef(false)
  const prevSubOpenRef = useRef(false)
  const prevVersionOpenRef = useRef(false)

  useEffect(() => {
    if (prevAudioOpenRef.current && !audioDialogOpen) {
      const timer = setTimeout(() => {
        setFocus('PLAYER_AUDIO')
        audioButtonRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
    prevAudioOpenRef.current = audioDialogOpen
  }, [audioDialogOpen])

  useEffect(() => {
    if (prevSubOpenRef.current && !subtitleDialogOpen) {
      const timer = setTimeout(() => {
        setFocus('PLAYER_SUBTITLES')
        subButtonRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
    prevSubOpenRef.current = subtitleDialogOpen
  }, [subtitleDialogOpen])

  useEffect(() => {
    if (prevVersionOpenRef.current && !versionDialogOpen) {
      const timer = setTimeout(() => {
        if (playbackError) {
          setFocus('PLAYER_ERROR_VERSION')
          errorVersionButtonRef.current?.focus()
        } else {
          setFocus('PLAYER_VERSION')
          versionButtonRef.current?.focus()
        }
      }, 50)
      return () => clearTimeout(timer)
    }
    prevVersionOpenRef.current = versionDialogOpen
  }, [versionDialogOpen, playbackError])

  // Dismiss open dialogs on mao:close-dialog (e.g. TV remote Back button)
  useEffect(() => {
    const handleClose = () => {
      if (audioDialogOpen) setAudioDialogOpen(false)
      if (subtitleDialogOpen) setSubtitleDialogOpen(false)
      if (versionDialogOpen) setVersionDialogOpen(false)
    }
    window.addEventListener('mao:close-dialog', handleClose)
    return () => window.removeEventListener('mao:close-dialog', handleClose)
  }, [audioDialogOpen, subtitleDialogOpen, versionDialogOpen])

  useEffect(() => {
    return () => {
      if (seekDebounceTimerRef.current) {
        clearTimeout(seekDebounceTimerRef.current)
      }
      if (seekSafetyTimeoutRef.current) {
        clearTimeout(seekSafetyTimeoutRef.current)
      }
      if (overlayTimeoutRef.current) {
        clearTimeout(overlayTimeoutRef.current)
      }
      if (pauseTimeoutRef.current) {
        clearTimeout(pauseTimeoutRef.current)
      }
      if (progressTimeoutRef.current) {
        clearTimeout(progressTimeoutRef.current)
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
    reportProgress(currentPos, true, trackId, selectedSubTrackIdRef.current)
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
    setSelectedSubTrackId(trackId)
    const currentPos = Math.floor(currentMovieTime)
    reportProgress(currentPos, true, selectedAudioTrackIdRef.current, trackId ?? null)
    navigate({
      search: (prev) => ({
        ...prev,
        mediaId: selectedMediaId,
        sub: trackId !== undefined ? trackId : -1,
      }),
      replace: true,
    })
    setSubtitleDialogOpen(false)
    applySubtitleTrack(videoRef.current, trackId)
  }

  const handleSelectMediaFile = (fileId: number) => {
    const file = mediaFiles.find((m) => m.id === fileId)
    const currentPos = Math.floor(currentMovieTime)
    const defaultAudio = file?.audio_codec?.[0]?.id
    wasPlayingBeforeSeekRef.current = isPlayingRef.current
    setStreamStartTime(currentPos)
    setCurrentTime(0)
    setPlaybackError(null)
    reportProgress(currentPos, true, defaultAudio, null)
    setSelectedSubTrackId(undefined)
    navigate({
      search: (prev) => ({
        ...prev,
        mediaId: fileId,
        audio: defaultAudio,
        sub: -1,
      }),
      replace: true,
    })
    setVersionDialogOpen(false)
    applySubtitleTrack(videoRef.current, undefined)
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const keyCode = e.keyCode

      if (playbackError) {
        if (keyCode === 461 || e.key === 'Escape' || e.key === 'Back') {
          e.preventDefault()
          e.stopPropagation()
          handleBack()
          return
        }
      }

      if (isDialogOpen) {
        if (keyCode === 461 || e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          if (audioDialogOpen) setAudioDialogOpen(false)
          if (subtitleDialogOpen) setSubtitleDialogOpen(false)
          if (versionDialogOpen) setVersionDialogOpen(false)
        }
        return
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return

      // If overlay is hidden: any key press should show overlay and focus play/pause button
      if (!mouseMoved) {
        setMouseMoved(true)
        setTimeout(() => {
          setFocus('PLAYER_PLAY_PAUSE')
          playButtonRef.current?.focus()
        }, 50)

        // WebOS Back button (461) or Escape: exit player and go back
        if (keyCode === 461 || e.key === 'Escape') {
          e.preventDefault()
          handleBack()
          return
        }

        // Left / Right: seek 10 seconds
        if (e.key === 'ArrowLeft' || keyCode === 37) {
          e.preventDefault()
          seekRelative(-10)
          return
        }
        if (e.key === 'ArrowRight' || keyCode === 39) {
          e.preventDefault()
          seekRelative(10)
          return
        }

        // Space, 'k', MediaPlayPause, or Enter: toggle play
        if (e.key === ' ' || e.key === 'k' || e.key === 'MediaPlayPause' || keyCode === 179 || e.key === 'Enter' || keyCode === 13) {
          e.preventDefault()
          togglePlay()
          return
        }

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

        // For any other key, overlay is shown and play/pause is focused
        e.preventDefault()
        return
      }

      // Overlay is visible:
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
          hasUserPausedRef.current = false
          videoRef.current.play().catch(() => { })
        }
      } else if (e.key === 'MediaPause' || keyCode === 19) {
        e.preventDefault()
        if (videoRef.current && !videoRef.current.paused) {
          hasUserPausedRef.current = true
          videoRef.current.pause()
        }
      } else if (e.key === 'MediaStop' || keyCode === 413) {
        e.preventDefault()
        handleBack()
      } else if (e.key === 'ArrowLeft' || keyCode === 37) {
        const activeKey = getCurrentFocusKey()
        // If not on an element that shifts focus to left (e.g. on Play, Mute, Back, or unfocused)
        if (!activeKey || activeKey === 'PLAYER_PLAY_PAUSE' || activeKey === 'PLAYER_MUTE' || activeKey === 'PLAYER_BACK') {
          e.preventDefault()
          seekRelative(-10)
        }
      } else if (e.key === 'ArrowRight' || keyCode === 39) {
        const activeKey = getCurrentFocusKey()
        // If not on an element that shifts focus to right (e.g. on Play, Fullscreen, Back, or unfocused)
        if (!activeKey || activeKey === 'PLAYER_PLAY_PAUSE' || activeKey === 'PLAYER_FULLSCREEN' || activeKey === 'PLAYER_BACK') {
          e.preventDefault()
          seekRelative(10)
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
        onError={(e) => {
          const video = e.currentTarget
          const err = video.error
          if (err) {
            let message = 'An error occurred during playback.'
            if (err.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
              message = 'The audio or video format / codec of this stream is not supported by your device or browser.'
            } else if (err.code === MediaError.MEDIA_ERR_DECODE) {
              message = 'A media decoding error occurred while playing this stream.'
            } else if (err.code === MediaError.MEDIA_ERR_NETWORK) {
              message = 'A network error caused the media download to fail.'
            }
            setPlaybackError({
              title: 'Playback Error',
              message,
              details: `Error Code ${err.code}: ${err.message || 'Format not supported'}`,
            })
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => {
          setIsPlaying(false)
          setIsPlaybackRunning(false)
        }}
        onWaiting={() => {
          setIsBuffering(true)
          setIsPlaybackRunning(false)
        }}
        onStalled={() => {
          setIsBuffering(true)
        }}
        onLoadStart={() => {
          setIsBuffering(true)
        }}
        onSeeking={() => {
          setIsBuffering(true)
          setIsPlaybackRunning(false)
        }}
        onProgress={() => {
          if (isPlaybackRunning) {
            setIsBackgroundBuffering(true)
            if (progressTimeoutRef.current) {
              clearTimeout(progressTimeoutRef.current)
            }
            progressTimeoutRef.current = setTimeout(() => {
              setIsBackgroundBuffering(false)
            }, 600)
          }
        }}
        onCanPlay={() => {
          setIsBuffering(false)
          if (isSeekingRef.current && !wasPlayingBeforeSeekRef.current) {
            isSeekingRef.current = false
            setIsSeeking(false)
            pendingSeekTargetRef.current = null
          }
        }}
        onLoadedData={() => {
          setIsBuffering(false)
        }}
        onPlaying={() => {
          setIsPlaying(true)
          setIsBuffering(false)
          setIsPlaybackRunning(true)
          if (isSeekingRef.current) {
            isSeekingRef.current = false
            setIsSeeking(false)
            pendingSeekTargetRef.current = null
            wasPlayingBeforeSeekRef.current = false
          }
        }}
        onSeeked={() => {
          if (isSeekingRef.current) {
            isSeekingRef.current = false
            setIsSeeking(false)
            pendingSeekTargetRef.current = null
            if (wasPlayingBeforeSeekRef.current && videoRef.current?.paused) {
              videoRef.current.play().catch(() => { })
              wasPlayingBeforeSeekRef.current = false
            }
          }
        }}
        onTimeUpdate={() => {
          if (!isSeekingRef.current && videoRef.current) {
            setCurrentTime(videoRef.current.currentTime)
            if (!videoRef.current.paused) {
              setIsPlaybackRunning(true)
              setIsBuffering(false)
            }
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

      {/* Center Buffering Indicator: shown when there is no playback and waiting on data */}
      <AnimatePresence>
        {showCenterBuffering && (
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-0 flex items-center justify-center pointer-events-none z-20"
          >
            <Loader2 className="size-12 animate-spin text-muted-foreground" />
          </motion.div>
        )}
      </AnimatePresence>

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
            <FocusContext.Provider value={playerFocusKey}>
              <div ref={playerFocusRef} className="contents">
                <div className="fixed w-full h-[35vh] top-0 bg-linear-to-b from-black/80 to-transparent py-10 px-16 pointer-events-auto">
                  <div className="flex items-center justify-between gap-6">
                    <div className="flex items-center justify-start gap-4">
                      {
                        !isWebOS() &&
                        <LinkButton
                          ref={(el: HTMLButtonElement | null) => {
                            backFocusRef.current = el
                            backButtonRef.current = el
                          }}
                          size="icon-lg"
                          variant="ghost"
                          to=".."
                          replace
                          onClick={(e) => {
                            e.preventDefault()
                            handleBack()
                          }}
                          className={cn(
                            "cursor-pointer transition-all",
                            backFocused && "ring-2 ring-white scale-110 bg-white/20 text-white"
                          )}
                        >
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

                    <div className="flex items-center gap-3">
                      {streamTags.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {streamTags.map((tag) => (
                            <span
                              key={tag}
                              className="border border-white/20 bg-black/60 text-white/90 text-xs px-2.5 py-0.5 rounded-sm font-semibold tracking-wide shadow-sm uppercase select-none"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Top Right Buffering Indicator: shown when playback is running */}
                      <AnimatePresence>
                        {showTopRightBuffering && (
                          <motion.div
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.8 }}
                            transition={{ duration: 0.15 }}
                            className="flex items-center justify-center pointer-events-none select-none"
                          >
                            <Loader2 className="size-6 animate-spin text-muted-foreground" />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>
                </div>

                <div className="fixed w-full h-[35vh] bottom-0 bg-linear-to-t from-black/80 to-transparent grid grid-rows-[1fr_auto] pointer-events-auto">
                  <div className="row-start-2 py-10 px-16 grid grid-rows-[1fr_auto] gap-6">
                    <div className="grid grid-cols-[auto_1fr_auto] gap-6 items-center">
                      <Button
                        ref={(el: HTMLButtonElement | null) => {
                          playFocusRef.current = el
                          playButtonRef.current = el
                        }}
                        size="icon-lg"
                        variant="ghost"
                        onClick={togglePlay}
                        title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                        className={cn(
                          "cursor-pointer transition-all",
                          playFocused && "ring-2 ring-white scale-110 bg-white text-black"
                        )}
                      >
                        {isPlaying ? <Pause className="fill-current" /> : <Play className="fill-current" />}
                      </Button>
                      <Slider
                        step={10}
                        value={[isSeeking ? seekValue : currentMovieTime]}
                        max={effectiveDuration > 0 ? effectiveDuration : 100}
                        thumbContent={
                          isSeeking ? (
                            <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 flex flex-col items-center pointer-events-none select-none z-30">
                              <div className="px-2.5 py-1 rounded bg-black/90 text-white font-mono text-xs tabular-nums shadow-lg border border-white/20 whitespace-nowrap">
                                {formatTime(seekValue)}
                              </div>
                              <div className="w-0 h-0 border-x-4 border-x-transparent border-t-4 border-t-black/90" />
                            </div>
                          ) : null
                        }
                        onValueChange={(val, details) => {
                          if (!details || details.reason === 'none') return
                          const raw = Array.isArray(val) ? val[0] : val
                          const v = Math.round(raw / 10) * 10
                          if (!isSeekingRef.current) {
                            const wasPlaying = isPlayingRef.current || (videoRef.current ? !videoRef.current.paused : false)
                            wasPlayingBeforeSeekRef.current = wasPlaying
                            if (wasPlaying && videoRef.current) {
                              videoRef.current.pause()
                            }
                          }
                          setIsSeeking(true)
                          isSeekingRef.current = true
                          setSeekValue(v)
                        }}
                        onValueCommitted={(val) => {
                          const raw = Array.isArray(val) ? val[0] : val
                          const v = Math.round(raw / 10) * 10
                          seekTo(v)
                        }}
                      />
                      <span className="font-mono tabular-nums text-sm whitespace-nowrap min-w-32 text-right">
                        {formatTime(isSeeking ? seekValue : currentMovieTime)} / {formatTime(effectiveDuration)}
                      </span>
                    </div>

                    <div className="flex gap-3 items-center justify-center">
                      <Button
                        ref={(el: HTMLButtonElement | null) => {
                          muteFocusRef.current = el
                          muteButtonRef.current = el
                        }}
                        variant="ghost"
                        size="icon"
                        onClick={toggleMute}
                        title={isMuted ? 'Unmute (m)' : 'Mute (m)'}
                        className={cn(
                          "cursor-pointer transition-all",
                          muteFocused && "ring-2 ring-white scale-110 bg-white/20 text-white"
                        )}
                      >
                        {isMuted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
                      </Button>

                      {mediaFiles.length > 1 && (
                        <>
                          <Button
                            ref={(el: HTMLButtonElement | null) => {
                              versionFocusRef.current = el
                              versionButtonRef.current = el
                            }}
                            variant="outline"
                            onClick={() => setVersionDialogOpen(true)}
                            className={cn(
                              "cursor-pointer transition-all",
                              versionFocused && "ring-2 ring-white scale-105 bg-white/20 text-white"
                            )}
                          >
                            Version: {activeMediaFile?.resolution_label || activeMediaFile?.resolution || `File #${activeMediaFile?.id}`}
                          </Button>
                          <VersionDialog
                            open={versionDialogOpen}
                            onOpenChange={setVersionDialogOpen}
                            containerRef={containerRef}
                            mediaFiles={mediaFiles}
                            selectedMediaId={selectedMediaId}
                            onSelect={handleSelectMediaFile}
                          />
                        </>
                      )}

                      <Button
                        ref={(el: HTMLButtonElement | null) => {
                          audioFocusRef.current = el
                          audioButtonRef.current = el
                        }}
                        onClick={() => setAudioDialogOpen(true)}
                        className={cn(
                          "cursor-pointer transition-all",
                          audioFocused && "ring-2 ring-white scale-105 bg-white/20 text-white"
                        )}
                      >
                        Audio: {selectedAudio ? (selectedAudio.track_name || [formatLanguageName(selectedAudio.language), selectedAudio.codec, selectedAudio.channels].filter(Boolean).join(' ')) : 'No Audio Available'}
                      </Button>
                      <AudioTrackDialog
                        open={audioDialogOpen}
                        onOpenChange={setAudioDialogOpen}
                        containerRef={containerRef}
                        audioTracks={activeMediaFile?.audio_codec}
                        selectedAudioTrackId={selectedAudioTrackId}
                        onSelect={handleSelectAudio}
                      />

                      <Button
                        ref={(el: HTMLButtonElement | null) => {
                          subFocusRef.current = el
                          subButtonRef.current = el
                        }}
                        onClick={() => setSubtitleDialogOpen(true)}
                        className={cn(
                          "cursor-pointer transition-all",
                          subFocused && "ring-2 ring-white scale-105 bg-white/20 text-white"
                        )}
                      >
                        Subtitles: {selectedSubtitle ? `${selectedSubtitle.track_name || [formatLanguageName(selectedSubtitle.language), selectedSubtitle.format].filter(Boolean).join(' ') || 'Track ' + selectedSubtitle.id}${selectedSubtitle.is_sdh ? ' (SDH)' : ''}`.trim() : 'Off'}
                      </Button>
                      <SubtitleTrackDialog
                        open={subtitleDialogOpen}
                        onOpenChange={setSubtitleDialogOpen}
                        containerRef={containerRef}
                        subtitleTracks={activeMediaFile?.subtitle_tracks}
                        selectedSubTrackId={selectedSubTrackId}
                        onSelect={handleSelectSubtitle}
                      />

                      <Button
                        ref={(el: HTMLButtonElement | null) => {
                          fullscreenFocusRef.current = el
                          fullscreenButtonRef.current = el
                        }}
                        variant="ghost"
                        size="icon"
                        onClick={toggleFullscreen}
                        title={isFullscreen ? 'Exit Fullscreen (f)' : 'Fullscreen (f)'}
                        className={cn(
                          "cursor-pointer transition-all",
                          fullscreenFocused && "ring-2 ring-white scale-110 bg-white/20 text-white"
                        )}
                      >
                        {isFullscreen ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </FocusContext.Provider>
          </motion.div>
        }
      </AnimatePresence>

      {/* Unsupported Format / Playback Error Dialog */}
      <AnimatePresence>
        {playbackError && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="absolute inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-6 pointer-events-auto"
          >
            <div className="bg-zinc-900 border border-zinc-700/80 rounded-xl p-8 max-w-lg w-full shadow-2xl flex flex-col items-center text-center space-y-5">
              <div className="size-16 rounded-full bg-destructive/10 flex items-center justify-center text-destructive">
                <AlertCircle className="size-8" />
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl font-bold text-white tracking-tight">{playbackError.title}</h2>
                <p className="text-zinc-300 text-sm leading-relaxed">{playbackError.message}</p>
                {/* {!isWebOS() && playbackError.details && (
                  <p className="text-xs font-mono text-zinc-500 bg-zinc-950/60 px-3 py-1.5 rounded border border-zinc-800 break-all">
                    {playbackError.details}
                  </p>
                )} */}
              </div>
              <div className="flex items-center gap-4 pt-2 w-full justify-center">
                {mediaFiles.length > 1 && (
                  <Button
                    ref={(el) => {
                      errorVersionRef.current = el
                      errorVersionButtonRef.current = el
                    }}
                    variant="secondary"
                    size="lg"
                    onClick={() => setVersionDialogOpen(true)}
                    className={cn(
                      'cursor-pointer transition-all',
                      errorVersionFocused && 'ring-2 ring-white scale-105 bg-white text-black font-semibold'
                    )}
                  >
                    Switch Version
                  </Button>
                )}
                <Button
                  ref={(el) => {
                    errorBackRef.current = el
                    errorBackButtonRef.current = el
                  }}
                  variant="default"
                  size="lg"
                  onClick={handleBack}
                  className={cn(
                    'cursor-pointer transition-all',
                    errorBackFocused && 'ring-2 ring-white scale-105 bg-white text-black font-semibold'
                  )}
                >
                  Go Back
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
