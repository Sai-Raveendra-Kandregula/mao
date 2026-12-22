import { createFileRoute, useNavigate, type ErrorComponentProps } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useHeaderContext } from '../context/header'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { useAuth } from '../context/auth'
import { useUpdateWatchProgress } from '../api/generated/hooks/useUpdateWatchProgress'
import { createPlaybackSession } from '../api/generated/clients/createPlaybackSession'
import type { PlaybackSessionResponse } from '../api/generated/types/PlaybackSessionResponse'
import { Button } from '#components/ui/button'
import { ArrowLeft, Loader2, Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { cn } from 'cn'
import { Slider } from '#components/ui/slider'
import Hls from 'hls.js'
import { AnimatePresence, motion } from 'motion/react'
import { isWebOS } from '#lib/platform'
import { useFocusable, FocusContext, setFocus, doesFocusableExist, getCurrentFocusKey, markNavigatingBack, canGoBackInApp } from '#lib/spatial-navigation'
import { z } from 'zod'
import { ErrorScreen, extractErrorMessage } from '#components/error-screen'
import { useGetMovieById } from '../api/generated/hooks/useGetMovieById'
import { getCachedClientPlaybackCapabilities, getClientPlaybackCapabilities } from '#lib/media-capabilities'
import { SubtitleOverlay } from '#components/mao/subtitle-overlay'
import { AudioTrackDialog, SubtitleTrackDialog, VersionDialog } from '#components/mao/player/track-dialogs'
import { PlayerChaptersCarousel } from '#components/mao/player/chapters-carousel'
import { PostPlaybackOverlay } from '#components/mao/player/post-playback-overlay'
import { CreditsPrompt } from '#components/mao/player/credits-prompt'
import { useGetMediaFileCredits } from '../api/generated/hooks/useGetMediaFileCredits'
import { formatAudioTrackLabel, formatSubtitleTrackLabel, formatTime, resolveStreamStartTime, selectForcedSubtitleTrack } from '#lib/player-formatting'

const playSearchSchema = z.object({
  title_id: z.coerce.number(),
  mediaId: z.coerce.number().optional(),
  audio: z.coerce.number().optional(),
  sub: z.coerce.number().optional(),
  from_start: z.coerce.boolean().optional(),
  start_at: z.coerce.number().optional(),
  fromTrigger: z.string().optional(),
})

function PlayErrorComponent({ error, reset }: ErrorComponentProps) {
  const params = Route.useSearch()
  const navigate = useNavigate()
  const { message, details } = extractErrorMessage(
    error,
    'Failed to start playback session for this title.'
  )

  const handleBack = () => {
    markNavigatingBack()
    if (canGoBackInApp()) {
      window.history.back()
    } else {
      const from = params.fromTrigger || ''
      navigate({
        to: '/',
        replace: true,
        search: {
          title_id: params.title_id,
          ...(from ? { fromTrigger: from } : {}),
        },
      })
    }
  }

  return (
    <ErrorScreen
      title="Playback Failed"
      message={message}
      details={details}
      onRetry={() => {
        reset()
      }}
      onBack={handleBack}
    />
  )
}

export const Route = createFileRoute('/play')({
  validateSearch: playSearchSchema,
  gcTime: 0,
  component: RouteComponent,
  errorComponent: PlayErrorComponent,
})

let stopHlsTimer: ReturnType<typeof setTimeout> | null = null

function RouteComponent() {
  const { setType } = useHeaderContext()
  const search = Route.useSearch()
  const movieInfo = useGetMovieById(
    { path: { id: search.title_id } },
    {
      query: {
        retry: (count, err: any) => {
          if (err?.status === 404) return false
          return count < 2
        },
      },
    },
  )
  useDocumentTitle(movieInfo.data?.title ? `Playing ${movieInfo.data.title}` : 'Player')

  const navigate = useNavigate({ from: Route.fullPath })

  const [playbackSession, setPlaybackSession] = useState<PlaybackSessionResponse | null>(null)
  const [showPostPlayback, setShowPostPlayback] = useState(false)
  const [hasVideoEnded, setHasVideoEnded] = useState(false)
  const [creditsDismissed, setCreditsDismissed] = useState(false)
  const isDirectStream = Boolean(playbackSession?.stream_url && !playbackSession.stream_url.includes('.m3u8'))
  const [streamStartTime, setStreamStartTime] = useState<number>(0)

  const streamIdRef = useRef(playbackSession?.stream_id ?? '')
  streamIdRef.current = playbackSession?.stream_id ?? ''

  useEffect(() => {
    if (stopHlsTimer) {
      clearTimeout(stopHlsTimer)
      stopHlsTimer = null
    }
  }, [])

  const containerRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const hlsRef = useRef<Hls | null>(null)
  const isPlayingRef = useRef(false)
  const isInitialLoadRef = useRef(true)
  const wasPlayingBeforeSeekRef = useRef(false)
  const seekDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isSeekingRef = useRef(false)
  const seekValueRef = useRef(0)
  const pendingSeekTargetRef = useRef<number | null>(null)
  const seekSafetyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const playbackAbortRef = useRef<AbortController | null>(null)

  const cancelPendingSeek = useCallback(() => {
    if (seekDebounceTimerRef.current) {
      clearTimeout(seekDebounceTimerRef.current)
      seekDebounceTimerRef.current = null
    }
    if (seekSafetyTimeoutRef.current) {
      clearTimeout(seekSafetyTimeoutRef.current)
      seekSafetyTimeoutRef.current = null
    }
  }, [])

  const requestPlaybackSession = useCallback(
    async (
      body: Parameters<typeof createPlaybackSession>[0]['body']
    ): Promise<PlaybackSessionResponse | null> => {
      cancelPendingSeek()
      playbackAbortRef.current?.abort()
      const controller = new AbortController()
      playbackAbortRef.current = controller

      try {
        const session = await createPlaybackSession({
          path: { id: search.title_id },
          body,
          signal: controller.signal,
        }).unwrap()
        if (controller.signal.aborted) {
          return null
        }
        return session
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') {
          return null
        }
        throw err
      } finally {
        if (playbackAbortRef.current === controller) {
          playbackAbortRef.current = null
        }
      }
    },
    [cancelPendingSeek, search.title_id]
  )

  const [mouseMoved, setMouseMoved] = useState(false)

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

  useEffect(() => {
    let cancelled = false
    setPlaybackSession(null)
    setPlaybackError(null)
    setIsBuffering(true)
    setCurrentTime(0)
    setStreamStartTime(0)

    const startSession = async () => {
      try {
        const body: Record<string, unknown> = {
          capabilities: await getClientPlaybackCapabilities(),
        }
        if (search.from_start) body.from_start = true
        if (search.mediaId) body.media_file_id = Number(search.mediaId)
        if (search.audio !== undefined) body.audio_track_id = Number(search.audio)
        if (search.sub !== undefined) body.subtitle_track_id = Number(search.sub)
        if (search.start_at !== undefined) body.start_seconds = Number(search.start_at)

        const session = await createPlaybackSession({
          path: { id: search.title_id },
          body,
        }).unwrap()
        if (cancelled) return
        setPlaybackSession(session)
        setStreamStartTime(resolveStreamStartTime(session))
      } catch (err: any) {
        if (cancelled) return
        console.error('Failed to start playback session:', err)
        const { message, details } = extractErrorMessage(err, 'Failed to start playback session for this title.')
        setPlaybackError({
          title: 'Playback Failed',
          message,
          details,
        })
        setIsBuffering(false)
      }
    }

    void startSession()
    return () => {
      cancelled = true
    }
  }, [search.title_id, search.mediaId, search.audio, search.sub, search.from_start, search.start_at])

  const isWaitingOnData = (isBuffering || isSeeking) && !hasUserPausedRef.current && !playbackError
  const showCenterBuffering = isWaitingOnData && !isPlaybackRunning
  const showTopRightBuffering = isPlaybackRunning && (isBuffering || isBackgroundBuffering)
  const [isLongBuffering, setIsLongBuffering] = useState(false)

  useEffect(() => {
    if (!isWaitingOnData) {
      setIsLongBuffering(false)
      return
    }
    const timer = setTimeout(() => {
      setIsLongBuffering(true)
    }, 2000)
    return () => clearTimeout(timer)
  }, [isWaitingOnData])

  const showOverlay = mouseMoved || Boolean(playbackError) || isLongBuffering

  const auth = useAuth()
  const token = auth?.token ?? (typeof window !== 'undefined' ? localStorage.getItem('mao_token') : null)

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
  const [chaptersCarouselOpen, setChaptersCarouselOpen] = useState(false)
  const [focusedChapterIndex, setFocusedChapterIndex] = useState<number | null>(null)
  const wasPlayingBeforeChaptersRef = useRef(false)
  const isDialogOpen = audioDialogOpen || subtitleDialogOpen || versionDialogOpen

  // Keep isPlayingRef in sync with isPlaying
  useEffect(() => {
    isPlayingRef.current = isPlaying
  }, [isPlaying])

  // Derived selection state: media file ID and track IDs
  const mediaFiles = movieInfo.data?.media_files || []
  const activeMediaFile = (playbackSession?.media_file_id ? mediaFiles.find((m) => m.id === playbackSession.media_file_id) : undefined) || mediaFiles[0]
  const selectedMediaId = activeMediaFile?.id || playbackSession?.media_file_id || search.mediaId
  const selectedMediaIdRef = useRef(selectedMediaId)
  selectedMediaIdRef.current = selectedMediaId

  useEffect(() => {
    setCreditsDismissed(false)
    setHasVideoEnded(false)
  }, [search.title_id, selectedMediaId])

  const creditsQuery = useGetMediaFileCredits(
    { path: { id: selectedMediaId ?? 0 } },
    {
      query: {
        enabled: Boolean(selectedMediaId && playbackSession && playbackSession.credits_start_seconds == null),
        refetchInterval: (query) => (query.state.data?.status === 'pending' ? 5000 : false),
      },
    }
  )

  const creditsStartSeconds = playbackSession?.credits_start_seconds ?? creditsQuery.data?.credits_start_seconds ?? null
  const creditsEndSeconds = playbackSession?.credits_end_seconds ?? creditsQuery.data?.credits_end_seconds ?? null

  const hasLoggedStartRef = useRef(false)
  const hasLoggedStopRef = useRef(false)
  const tokenRef = useRef(token)
  tokenRef.current = token

  const sendPlaybackActivity = useCallback(
    (
      eventType: 'started_playing' | 'stopped_playing' | 'playback_error',
      details?: string,
      keepalive = false
    ) => {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (tokenRef.current) {
          headers.Authorization = `Bearer ${tokenRef.current}`
        }
        void fetch('/api/activity/events', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            event_type: eventType,
            movie_id: search.title_id,
            media_file_id: selectedMediaIdRef.current ?? null,
            details: details ?? null,
          }),
          keepalive,
        }).catch(() => {})
      } catch {
        // Ignore telemetry errors
      }
    },
    [search.title_id]
  )

  const selectedAudioTrackId = playbackSession?.audio_track_id ?? activeMediaFile?.audio_codec?.[0]?.id

  const [selectedSubTrackId, setSelectedSubTrackId] = useState<number | undefined>(() => {
    return (playbackSession?.subtitle_track_id !== null && playbackSession?.subtitle_track_id !== undefined && playbackSession.subtitle_track_id > 0)
      ? playbackSession.subtitle_track_id
      : undefined
  })

  useEffect(() => {
    setSelectedSubTrackId(
      (playbackSession?.subtitle_track_id !== null && playbackSession?.subtitle_track_id !== undefined && playbackSession.subtitle_track_id > 0)
        ? playbackSession.subtitle_track_id
        : undefined
    )
  }, [playbackSession?.subtitle_track_id])

  const selectedAudioTrackIdRef = useRef(selectedAudioTrackId)
  selectedAudioTrackIdRef.current = selectedAudioTrackId
  const selectedSubTrackIdRef = useRef(selectedSubTrackId)
  selectedSubTrackIdRef.current = selectedSubTrackId

  const chapters = useMemo(
    () => playbackSession?.chapters ?? activeMediaFile?.chapters ?? [],
    [playbackSession?.chapters, activeMediaFile?.chapters]
  )

  const getChapterAtTime = useCallback(
    (t: number) => {
      for (let i = chapters.length - 1; i >= 0; i--) {
        if (t >= chapters[i].start_seconds) return chapters[i]
      }
      return chapters[0] ?? null
    },
    [chapters]
  )

  const seekDisplayChapter = useMemo(
    () => getChapterAtTime(seekValue),
    [getChapterAtTime, seekValue]
  )
  
  // Duration handling: prefer media_file duration_seconds, fallback to movie runtime in seconds
  const fallbackDuration = (activeMediaFile as any)?.duration_seconds || ((movieInfo.data?.runtime || 0) * 60) || 0
  const [duration, setDuration] = useState<number>(fallbackDuration)
  const effectiveDuration = fallbackDuration > 0 ? fallbackDuration : (isFinite(duration) && duration > 0 ? duration : 0)
  
  // Actual current movie playback timestamp
  const currentMovieTime = Math.min(effectiveDuration > 0 ? effectiveDuration : Infinity, streamStartTime + currentTime)

  const inCreditsStretch = Boolean(
    !showPostPlayback &&
    !creditsDismissed &&
    !playbackError &&
    creditsStartSeconds != null &&
    currentMovieTime >= creditsStartSeconds &&
    (creditsEndSeconds == null || currentMovieTime < creditsEndSeconds)
  )

  useEffect(() => {
    if (creditsDismissed && creditsStartSeconds != null && currentMovieTime < creditsStartSeconds - 5) {
      setCreditsDismissed(false)
    }
  }, [creditsDismissed, creditsStartSeconds, currentMovieTime])
  
  const queryClient = useQueryClient()
  const updateProgressMutation = useUpdateWatchProgress({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({
          predicate: (query) => {
            const key = query.queryKey?.[0] as any
            return (
              typeof key?.url === 'string' &&
              (key.url.startsWith('/api/user/progress') ||
                key.url === '/api/movies/recommended' ||
                key.url === '/api/home' ||
                (key.url === '/api/movies/:id' && key.params?.id === search.title_id))
            )
          },
        })
      },
    },
  })
  const lastReportedTimeRef = useRef(0)
  const currentMovieTimeRef = useRef(currentMovieTime)
  currentMovieTimeRef.current = currentMovieTime
  const reportProgressRef = useRef<((pos: number, force?: boolean, audioId?: number | null, subId?: number | null) => void) | null>(null)
  
  const currentChapter = useMemo(
    () => getChapterAtTime(isSeeking ? seekValue : currentMovieTime),
    [getChapterAtTime, isSeeking, seekValue, currentMovieTime]
  )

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
          movie_id: search.title_id,
          media_file_id: selectedMediaId,
          position_seconds: posInt,
          duration_seconds: Math.floor(effectiveDuration),
          audio_track_id: audioToReport ?? null,
          subtitle_track_id: subToReport ?? null,
        },
      })
    },
    [selectedMediaId, effectiveDuration, search.title_id, updateProgressMutation]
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
          return (
            typeof key?.url === 'string' &&
            (key.url.startsWith('/api/user/progress') ||
              key.url === '/api/home' ||
              (key.url === '/api/movies/:id' && key.params?.id === search.title_id))
          )
        },
      })
    }
  }, [queryClient])

  const { activeProfile } = useAuth()
  const selectedAudio = activeMediaFile?.audio_codec?.find((a) => a.id === selectedAudioTrackId) || activeMediaFile?.audio_codec?.[0]
  const rawSelectedSubtitle = activeMediaFile?.subtitle_tracks?.find((s) => s.id === selectedSubTrackId)
  const selectedSubtitle = rawSelectedSubtitle && !rawSelectedSubtitle.is_forced ? rawSelectedSubtitle : undefined
  const activeForcedSubtitle = useMemo(
    () =>
      selectForcedSubtitleTrack(
        activeMediaFile?.subtitle_tracks,
        selectedAudio?.language,
        activeProfile?.subtitle_preferences?.preferred_languages
      ),
    [activeMediaFile?.subtitle_tracks, selectedAudio?.language, activeProfile?.subtitle_preferences?.preferred_languages]
  )

  const isAudioTranscoding = Boolean(
    playbackSession?.audio_transcoding &&
    playbackSession?.target_audio_codec &&
    playbackSession.target_audio_codec !== 'copy'
  )

  const transcodedAudioLabel = useMemo(() => {
    if (!isAudioTranscoding) return ''
    const codecMap: Record<string, string> = {
      eac3: 'DD+',
      ac3: 'DD',
      aac: 'AAC',
      mp3: 'MP3',
      opus: 'Opus',
      flac: 'FLAC',
    }
    const codecKey = (playbackSession?.target_audio_codec || '').toLowerCase()
    const codecLabel = codecMap[codecKey] || codecKey.toUpperCase()
    const ch = playbackSession?.target_audio_channels
    const chLabel = ch === 6 ? '5.1' : ch === 8 ? '7.1' : ch === 2 ? '2.0' : ch ? `${ch}ch` : ''
    return [codecLabel, chLabel].filter(Boolean).join(' ')
  }, [isAudioTranscoding, playbackSession?.target_audio_codec, playbackSession?.target_audio_channels])

  // Stream tags for currently selected tracks
  const streamTags = useMemo(() => {
    const tags: Array<{ key: string; label: string; dimmed?: boolean; accent?: boolean }> = []

    // 1. Video resolution and HDR tags from the active media file
    if (activeMediaFile?.tags && activeMediaFile.tags.length > 0) {
      for (const t of activeMediaFile.tags) {
        tags.push({ key: `v-${t}`, label: t })
      }
    }
    if (playbackSession?.video_transcoding && playbackSession?.target_video_codec && playbackSession.target_video_codec !== 'copy') {
      tags.push({
        key: `v-trans-${playbackSession.target_video_codec}`,
        label: `→ ${playbackSession.target_video_codec.toUpperCase()}`,
        accent: true,
      })
    }

    // 2. Audio tags from the SELECTED audio track (codec, channels, language)
    if (selectedAudio?.tags && selectedAudio.tags.length > 0) {
      for (const t of selectedAudio.tags) {
        tags.push({ key: `a-${t}`, label: t, dimmed: isAudioTranscoding })
      }
    } else if (selectedAudio) {
      if (selectedAudio.codec) tags.push({ key: `a-c-${selectedAudio.codec}`, label: selectedAudio.codec, dimmed: isAudioTranscoding })
      if (selectedAudio.channels === '7.1' || selectedAudio.channels === '5.1') {
        tags.push({ key: `a-ch-${selectedAudio.channels}`, label: selectedAudio.channels, dimmed: isAudioTranscoding })
      }
      if (selectedAudio.language) {
        const lang = selectedAudio.language.toUpperCase().slice(0, 3)
        tags.push({ key: `a-l-${lang}`, label: lang, dimmed: isAudioTranscoding })
      }
    }
    if (isAudioTranscoding && transcodedAudioLabel) {
      tags.push({
        key: `a-trans-${transcodedAudioLabel}`,
        label: `→ ${transcodedAudioLabel}`,
        accent: true,
      })
    }

    // 3. Subtitle tags from the SELECTED subtitle track (language, SDH, CC)
    if (selectedSubTrackId !== undefined && selectedSubtitle) {
      if (selectedSubtitle.tags && selectedSubtitle.tags.length > 0) {
        for (const t of selectedSubtitle.tags) {
          tags.push({ key: `s-${t}`, label: t })
        }
      } else {
        const subLang = selectedSubtitle.language ? selectedSubtitle.language.toUpperCase().slice(0, 3) : ''
        if (subLang) tags.push({ key: `s-l-${subLang}`, label: `SUB: ${subLang}` })
        if (selectedSubtitle.is_sdh) tags.push({ key: 's-sdh', label: 'SDH' })
      }
    }

    return tags
  }, [
    activeMediaFile?.tags,
    playbackSession?.video_transcoding,
    playbackSession?.target_video_codec,
    selectedAudio,
    isAudioTranscoding,
    transcodedAudioLabel,
    selectedSubtitle,
    selectedSubTrackId,
  ])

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
    if (canGoBackInApp()) {
      window.history.back()
    } else {
      const from = search.fromTrigger || ''
      navigate({
        to: '/',
        replace: true,
        search: {
          title_id: search.title_id,
          ...(from ? { fromTrigger: from } : {}),
        },
      })
    }
  }, [navigate, search.title_id, search.fromTrigger])

  const replaceWithTitlePreview = useCallback(() => {
    markNavigatingBack()
    const from = search.fromTrigger || ''
    navigate({
      to: '/',
      replace: true,
      search: {
        title_id: search.title_id,
        ...(from ? { fromTrigger: from } : {}),
      },
    })
  }, [navigate, search.title_id, search.fromTrigger])

  const ignoreActivityUntilRef = useRef(0)

  const toggleFullscreen = (suppressOverlay = false) => {
    if (!containerRef.current) return
    if (suppressOverlay) {
      ignoreActivityUntilRef.current = Date.now() + 500
    }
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

  // Overlay inactivity auto-hide handler (starts 4s timer after inactivity; stays open during dialogs/seeking/pause/errors/long buffering)
  useEffect(() => {
    if (!isPlaying || isDialogOpen || isSeeking || showPostPlayback || Boolean(playbackError) || isLongBuffering) {
      if ((isPlaybackRunning && !isPlaying) || isDialogOpen || isSeeking) {
        setMouseMoved(true)
      }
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
    const onUserActivity = (e?: Event) => {
      if (Date.now() < ignoreActivityUntilRef.current) return
      if (
        e?.type === 'focusin' &&
        (e.target as HTMLElement | null)?.closest?.('[data-credits-prompt="true"]')
      ) {
        return
      }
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
  }, [isPlaying, isPlaybackRunning, isDialogOpen, isSeeking, playbackError, isLongBuffering])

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

  // Subtitle rendering & PiP bridge are handled by <SubtitleOverlay />

  // Stream URL directly from backend playback session
  const hlsUrl = useMemo(() => {
    if (!playbackSession?.stream_url) return undefined
    if (!token) return playbackSession.stream_url
    return `${playbackSession.stream_url}?token=${encodeURIComponent(token)}`
  }, [playbackSession?.stream_url, token])

  // Attach HLS stream to video element (native on webOS/Safari, Hls.js on desktop Chrome/Firefox)
  useEffect(() => {
    const video = videoRef.current
    if (!video || !hlsUrl) return

    const isInitial = isInitialLoadRef.current
    isInitialLoadRef.current = false
    const shouldPlay = isInitial || wasPlayingBeforeSeekRef.current || isPlayingRef.current || !hasUserPausedRef.current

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
          video.play().catch(() => { })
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
  }, [hlsUrl, isDirectStream])

  const seekTo = (targetSeconds: number) => {
    cancelPendingSeek()

    const video = videoRef.current
    if (!video) return

    const clampedTarget = Math.max(0, Math.min(effectiveDuration > 0 ? effectiveDuration : 999999, targetSeconds))

    if (isDirectStream) {
      video.currentTime = clampedTarget
      setCurrentTime(clampedTarget)
      isSeekingRef.current = false
      setIsSeeking(false)
      pendingSeekTargetRef.current = null
      if (wasPlayingBeforeSeekRef.current) {
        video.play().catch(() => { })
        wasPlayingBeforeSeekRef.current = false
      }
      return
    }

    // Lock seeking state until playback of new position actually starts
    setIsSeeking(true)
    isSeekingRef.current = true
    seekValueRef.current = clampedTarget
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
    }, 20000)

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
    if (isBuffered || (localTarget >= 0 && Math.abs(startSec - streamStartTime) < 1)) {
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
      setIsBuffering(true)
      void requestPlaybackSession({
        media_file_id: selectedMediaId,
        audio_track_id: selectedAudioTrackId,
        subtitle_track_id: selectedSubTrackId ?? null,
        start_seconds: startSec,
        capabilities: getCachedClientPlaybackCapabilities(),
      })
        .then((newSession) => {
          if (!newSession) return
          if (seekSafetyTimeoutRef.current) {
            clearTimeout(seekSafetyTimeoutRef.current)
            seekSafetyTimeoutRef.current = null
          }
          isSeekingRef.current = false
          setIsSeeking(false)
          pendingSeekTargetRef.current = null
          setStreamStartTime(resolveStreamStartTime(newSession))
          setCurrentTime(0)
          setPlaybackSession(newSession)
        })
        .catch((err) => {
          console.error('Failed to seek stream session:', err)
          if (seekSafetyTimeoutRef.current) {
            clearTimeout(seekSafetyTimeoutRef.current)
            seekSafetyTimeoutRef.current = null
          }
          isSeekingRef.current = false
          setIsSeeking(false)
          pendingSeekTargetRef.current = null
          const { message, details } = extractErrorMessage(err, 'Failed to seek stream position.')
          setPlaybackError({
            title: 'Seek Failed',
            message,
            details,
          })
        })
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
    const currentPos = isSeekingRef.current ? seekValueRef.current : currentMovieTime
    // Ensure base position is aligned to 10s intervals
    const basePos = Math.round(currentPos / 10) * 10
    const nextPos = Math.max(0, Math.min(effectiveDuration > 0 ? effectiveDuration : 999999, basePos + delta))
    setIsSeeking(true)
    isSeekingRef.current = true
    seekValueRef.current = nextPos
    setSeekValue(nextPos)

    if (seekDebounceTimerRef.current) {
      clearTimeout(seekDebounceTimerRef.current)
    }
    seekDebounceTimerRef.current = setTimeout(() => {
      seekTo(nextPos)
    }, 1000)
  }

  const openRecommendationsFromCredits = useCallback(() => {
    if (creditsEndSeconds != null && (effectiveDuration <= 0 || creditsEndSeconds < effectiveDuration - 5)) {
      setCreditsDismissed(true)
      seekTo(creditsEndSeconds)
      return
    }
    const finalPos = Math.max(currentMovieTimeRef.current, streamStartTime + (videoRef.current?.currentTime || 0))
    if (finalPos > 0) {
      currentMovieTimeRef.current = finalPos
      reportProgressRef.current?.(finalPos, true)
    }
    if (hasLoggedStartRef.current && !hasLoggedStopRef.current) {
      hasLoggedStopRef.current = true
      sendPlaybackActivity('stopped_playing', 'Entered credits', true)
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => { })
    }
    setShowPostPlayback(true)
  }, [creditsEndSeconds, effectiveDuration, sendPlaybackActivity, streamStartTime])

  const togglePlay = () => {
    if (!videoRef.current) return
    if (isSeekingRef.current) {
      wasPlayingBeforeSeekRef.current = true
      hasUserPausedRef.current = false
      seekTo(seekValueRef.current)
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
  const chaptersButtonRef = useRef<HTMLButtonElement | null>(null)
  const fullscreenButtonRef = useRef<HTMLButtonElement | null>(null)

  // Norigin Spatial Navigation setup for TV Mode
  const { ref: playerFocusRef, focusKey: playerFocusKey } = useFocusable({
    focusKey: 'PLAYER_ROOT',
    focusable: !showPostPlayback,
    isFocusBoundary: !showPostPlayback && !inCreditsStretch,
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

  const openChaptersCarousel = useCallback(() => {
    if (chapters.length === 0) return
    const wasPlaying = isPlayingRef.current || (videoRef.current ? !videoRef.current.paused : false)
    wasPlayingBeforeChaptersRef.current = wasPlaying
    if (wasPlaying && videoRef.current) {
      videoRef.current.pause()
    }
    const targetChapter = currentChapter ?? chapters[0]
    setFocusedChapterIndex(targetChapter.index)
    setChaptersCarouselOpen(true)
    setTimeout(() => {
      setFocus(`PLAYER_CHAPTER_${targetChapter.index}`)
    }, 50)
  }, [chapters, currentChapter])

  const closeChaptersCarousel = useCallback((resumeIfPlaying = true) => {
    setChaptersCarouselOpen(false)
    setFocusedChapterIndex(null)
    if (resumeIfPlaying && wasPlayingBeforeChaptersRef.current && videoRef.current) {
      videoRef.current.play().catch(() => {})
    }
    wasPlayingBeforeChaptersRef.current = false
  }, [])

  const handleSelectChapter = (startSeconds: number) => {
    wasPlayingBeforeSeekRef.current = wasPlayingBeforeChaptersRef.current
    closeChaptersCarousel(false)
    seekTo(startSeconds)
  }

  const focusedChapterRange = useMemo(() => {
    if (!chaptersCarouselOpen || focusedChapterIndex === null || effectiveDuration <= 0 || chapters.length === 0) {
      return null
    }
    const idx = chapters.findIndex((ch) => ch.index === focusedChapterIndex)
    if (idx === -1) return null
    const ch = chapters[idx]
    const next = chapters[idx + 1]
    const startSeconds = Math.max(0, ch.start_seconds)
    const endSeconds = next ? Math.min(effectiveDuration, next.start_seconds) : effectiveDuration
    if (endSeconds <= startSeconds) return null
    return {
      chapter: ch,
      startSeconds,
      endSeconds,
      leftPct: (startSeconds / effectiveDuration) * 100,
      widthPct: ((endSeconds - startSeconds) / effectiveDuration) * 100,
    }
  }, [chaptersCarouselOpen, focusedChapterIndex, effectiveDuration, chapters])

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
        } else if (chapters.length > 0 && doesFocusableExist('PLAYER_CHAPTERS')) {
          setFocus('PLAYER_CHAPTERS')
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
        } else if (chapters.length > 0 && doesFocusableExist('PLAYER_CHAPTERS')) {
          setFocus('PLAYER_CHAPTERS')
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
        } else if (chapters.length > 0 && doesFocusableExist('PLAYER_CHAPTERS')) {
          setFocus('PLAYER_CHAPTERS')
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
        if (chapters.length > 0 && doesFocusableExist('PLAYER_CHAPTERS')) {
          setFocus('PLAYER_CHAPTERS')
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

  const { ref: chaptersFocusRef, focused: chaptersFocused } = useFocusable({
    focusKey: 'PLAYER_CHAPTERS',
    focusable: chapters.length > 0,
    onEnterPress: () => {
      if (chaptersCarouselOpen) {
        closeChaptersCarousel(true)
      } else {
        openChaptersCarousel()
      }
    },
    onArrowPress: (direction) => {
      if (direction === 'left') {
        if (doesFocusableExist('PLAYER_SUBTITLES')) {
          setFocus('PLAYER_SUBTITLES')
        } else if (doesFocusableExist('PLAYER_AUDIO')) {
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
        if (chaptersCarouselOpen && chapters.length > 0) {
          const targetIdx = focusedChapterIndex ?? currentChapter?.index ?? chapters[0].index
          setFocus(`PLAYER_CHAPTER_${targetIdx}`)
        } else {
          setFocus('PLAYER_PLAY_PAUSE')
        }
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
        if (chapters.length > 0 && doesFocusableExist('PLAYER_CHAPTERS')) {
          setFocus('PLAYER_CHAPTERS')
        } else if (doesFocusableExist('PLAYER_SUBTITLES')) {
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



  // Revert focus to Play/Pause when overlay closes due to timeout,
  // and focus Play/Pause when overlay opens
  const prevShowOverlayRef = useRef(false)
  useEffect(() => {
    const wasVisible = prevShowOverlayRef.current
    prevShowOverlayRef.current = showOverlay
    if (showPostPlayback) return

    // 1. When overlay closes due to timeout:
    if (wasVisible && !showOverlay) {
      if (!inCreditsStretch) {
        setFocus('PLAYER_PLAY_PAUSE')
        playButtonRef.current?.focus()
      }
      return
    }

    // 2. When overlay becomes visible again:
    if (!wasVisible && showOverlay && !isDialogOpen && !playbackError && !inCreditsStretch) {
      const timer = setTimeout(() => {
        setFocus('PLAYER_PLAY_PAUSE')
        playButtonRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [showOverlay, isDialogOpen, playbackError, inCreditsStretch, showPostPlayback])

  // Restore focus to respective trigger button when dialogs close
  const prevAudioOpenRef = useRef(false)
  const prevSubOpenRef = useRef(false)
  const prevVersionOpenRef = useRef(false)
  const prevChaptersOpenRef = useRef(false)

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
          setFocus('ERROR_ACTION_RETRY')
        } else {
          setFocus('PLAYER_VERSION')
          versionButtonRef.current?.focus()
        }
      }, 50)
      return () => clearTimeout(timer)
    }
    prevVersionOpenRef.current = versionDialogOpen
  }, [versionDialogOpen, playbackError])

  useEffect(() => {
    if (prevChaptersOpenRef.current && !chaptersCarouselOpen) {
      const timer = setTimeout(() => {
        setFocus('PLAYER_CHAPTERS')
        chaptersButtonRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
    prevChaptersOpenRef.current = chaptersCarouselOpen
  }, [chaptersCarouselOpen])

  // Dismiss open dialogs or chapters carousel on mao:close-dialog (e.g. TV remote Back button)
  useEffect(() => {
    const handleClose = () => {
      if (audioDialogOpen) setAudioDialogOpen(false)
      if (subtitleDialogOpen) setSubtitleDialogOpen(false)
      if (versionDialogOpen) setVersionDialogOpen(false)
      if (chaptersCarouselOpen) closeChaptersCarousel(true)
    }
    window.addEventListener('mao:close-dialog', handleClose)
    return () => window.removeEventListener('mao:close-dialog', handleClose)
  }, [audioDialogOpen, subtitleDialogOpen, versionDialogOpen, chaptersCarouselOpen, closeChaptersCarousel])

  useEffect(() => {
    return () => {
      cancelPendingSeek()
      playbackAbortRef.current?.abort()
      playbackAbortRef.current = null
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
      const sid = streamIdRef.current
      if (hasLoggedStartRef.current && !hasLoggedStopRef.current) {
        hasLoggedStopRef.current = true
        sendPlaybackActivity(
          'stopped_playing',
          `Stopped at ${formatTime(currentMovieTimeRef.current)}`,
          true
        )
      }
      if (stopHlsTimer) {
        clearTimeout(stopHlsTimer)
      }
      stopHlsTimer = setTimeout(() => {
        try {
          const url = sid ? `/api/hls/stop?session=${encodeURIComponent(sid)}` : '/api/hls/stop'
          fetch(url, { method: 'POST', keepalive: true }).catch(() => { })
        } catch { }
        stopHlsTimer = null
      }, 2500)
    }
  }, [])

  const retryPlayback = async () => {
    setPlaybackError(null)
    setIsBuffering(true)
    const currentPos = Math.floor(currentMovieTime)
    wasPlayingBeforeSeekRef.current = true

    try {
      const newSession = await requestPlaybackSession({
        media_file_id: selectedMediaId,
        audio_track_id: selectedAudioTrackId,
        subtitle_track_id: selectedSubTrackId ?? null,
        start_seconds: currentPos,
        capabilities: getCachedClientPlaybackCapabilities(),
      })
      if (!newSession) return
      setStreamStartTime(resolveStreamStartTime(newSession))
      setCurrentTime(0)
      setPlaybackSession(newSession)
    } catch (err: any) {
      console.error('Playback retry failed:', err)
      const { message, details } = extractErrorMessage(err, 'Playback retry failed.')
      setPlaybackError({
        title: 'Playback Failed',
        message,
        details,
      })
    }
  }

  const handleSelectAudio = async (trackId: number) => {
    const currentPos = Math.floor(currentMovieTime)
    wasPlayingBeforeSeekRef.current = isPlayingRef.current
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause()
    }
    setIsBuffering(true)
    setPlaybackError(null)
    setAudioDialogOpen(false)

    try {
      const newSession = await requestPlaybackSession({
        media_file_id: selectedMediaId,
        audio_track_id: trackId,
        subtitle_track_id: selectedSubTrackId ?? null,
        start_seconds: currentPos,
        capabilities: getCachedClientPlaybackCapabilities(),
      })
      if (!newSession) return
      setStreamStartTime(resolveStreamStartTime(newSession))
      setCurrentTime(0)
      setPlaybackSession(newSession)
      reportProgress(currentPos, true, trackId, selectedSubTrackId ?? null)
    } catch (err: any) {
      console.error('Failed to switch audio track session:', err)
      setIsBuffering(false)
      const { message, details } = extractErrorMessage(err, 'Failed to switch audio track.')
      setPlaybackError({
        title: 'Audio Track Switch Failed',
        message,
        details,
      })
    }
  }

  const handleSelectSubtitle = (trackId?: number) => {
    setSelectedSubTrackId(trackId)
    const currentPos = Math.floor(currentMovieTime)
    setPlaybackSession((prev) => (prev ? {
      ...prev,
      subtitle_track_id: trackId ?? null,
    } : prev))
    setSubtitleDialogOpen(false)
    reportProgress(currentPos, true, selectedAudioTrackId, trackId ?? null)
  }

  const handleSelectMediaFile = async (fileId: number) => {
    const currentPos = Math.floor(currentMovieTime)
    wasPlayingBeforeSeekRef.current = isPlayingRef.current
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause()
    }
    setIsBuffering(true)
    setPlaybackError(null)
    setVersionDialogOpen(false)

    try {
      const newSession = await requestPlaybackSession({
        media_file_id: fileId,
        start_seconds: currentPos,
        capabilities: getCachedClientPlaybackCapabilities(),
      })
      if (!newSession) return
      setStreamStartTime(resolveStreamStartTime(newSession))
      setCurrentTime(0)
      setPlaybackSession(newSession)
      reportProgress(currentPos, true, newSession.audio_track_id, newSession.subtitle_track_id)
    } catch (err: any) {
      console.error('Failed to switch media file session:', err)
      setIsBuffering(false)
      const { message, details } = extractErrorMessage(err, 'Failed to switch version.')
      setPlaybackError({
        title: 'Version Switch Failed',
        message,
        details,
      })
    }
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showPostPlayback) return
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

      // Fullscreen toggle ('f'/'F'): toggle without triggering the player overlay
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault()
        e.stopPropagation()
        toggleFullscreen(true)
        return
      }

      const wasOverlayHidden = !showOverlay

      // If overlay is hidden: show it immediately and focus Play/Pause, while still
      // executing the key's action in the same pass.
      if (wasOverlayHidden) {
        setMouseMoved(true)
        setTimeout(() => {
          setFocus('PLAYER_PLAY_PAUSE')
          playButtonRef.current?.focus()
        }, 50)
      }

      // WebOS Back button (461) or Escape: close chapters carousel or exit player and go back
      if (keyCode === 461 || e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        if (chaptersCarouselOpen) {
          closeChaptersCarousel(true)
          return
        }
        if (inCreditsStretch) {
          setCreditsDismissed(true)
          return
        }
        handleBack()
        return
      }

      // If user was actively seeking with arrow keys / debounce and presses Enter or Space:
      if (isSeeking && (e.key === 'Enter' || keyCode === 13 || e.key === ' ' || e.key === 'k')) {
        e.preventDefault()
        e.stopPropagation()
        seekTo(seekValueRef.current)
        return
      }

      // Dedicated TV Rewind (412) / FastForward (417)
      if (e.key === 'MediaRewind' || keyCode === 412) {
        e.preventDefault()
        e.stopPropagation()
        seekRelative(-10)
        return
      }
      if (e.key === 'MediaFastForward' || keyCode === 417) {
        e.preventDefault()
        e.stopPropagation()
        seekRelative(10)
        return
      }

      // Space, 'k', MediaPlayPause (179), or Enter when overlay was hidden
      if (
        (e.key === ' ' ||
        e.key === 'k' ||
        e.key === 'MediaPlayPause' ||
        keyCode === 179 ||
        (wasOverlayHidden && (e.key === 'Enter' || keyCode === 13))) &&
        !getCurrentFocusKey()?.startsWith('CREDITS_PROMPT_')
      ) {
        e.preventDefault()
        e.stopPropagation()
        togglePlay()
      } else if (e.key === 'MediaPlay' || keyCode === 415) {
        e.preventDefault()
        e.stopPropagation()
        if (videoRef.current && videoRef.current.paused) {
          hasUserPausedRef.current = false
          videoRef.current.play().catch(() => { })
        }
      } else if (e.key === 'MediaPause' || keyCode === 19) {
        e.preventDefault()
        e.stopPropagation()
        if (videoRef.current && !videoRef.current.paused) {
          hasUserPausedRef.current = true
          videoRef.current.pause()
        }
      } else if (e.key === 'MediaStop' || keyCode === 413) {
        e.preventDefault()
        e.stopPropagation()
        handleBack()
      } else if (e.key === 'ArrowLeft' || keyCode === 37) {
        const activeKey = getCurrentFocusKey()
        if (activeKey?.startsWith('CREDITS_PROMPT_')) return
        if (wasOverlayHidden || !activeKey || activeKey === 'PLAYER_PLAY_PAUSE') {
          e.preventDefault()
          e.stopPropagation()
          seekRelative(-10)
        }
      } else if (e.key === 'ArrowRight' || keyCode === 39) {
        const activeKey = getCurrentFocusKey()
        if (activeKey?.startsWith('CREDITS_PROMPT_')) return
        if (wasOverlayHidden || !activeKey || activeKey === 'PLAYER_PLAY_PAUSE') {
          e.preventDefault()
          e.stopPropagation()
          seekRelative(10)
        }
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault()
        e.stopPropagation()
        toggleMute()
      } else if (wasOverlayHidden && !getCurrentFocusKey()?.startsWith('CREDITS_PROMPT_')) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    const handlePlayerBack = (e: Event) => {
      if (chaptersCarouselOpen) {
        e.preventDefault()
        closeChaptersCarousel(true)
      }
    }

    window.addEventListener('mao:player-back', handlePlayerBack)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('mao:player-back', handlePlayerBack)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [effectiveDuration, isPlaying, isDialogOpen, isSeeking, seekValue, currentMovieTime, showOverlay, showPostPlayback, inCreditsStretch, chaptersCarouselOpen, closeChaptersCarousel])

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative w-screen h-screen bg-black overflow-hidden select-none',
        !showOverlay && isPlaying && !isDialogOpen ? 'cursor-none' : 'cursor-default'
      )}
      onMouseMove={() => {
        if (Date.now() < ignoreActivityUntilRef.current) return
        setMouseMoved(true)
      }}
    >
      <video
        ref={videoRef}
        crossOrigin="anonymous"
        className={cn(
          'transition-all duration-300 ease-out',
          showPostPlayback && !hasVideoEnded
            ? 'fixed top-6 right-8 z-[60] aspect-video w-72 cursor-pointer rounded-xl border border-white/20 bg-black object-contain shadow-2xl sm:w-96'
            : 'h-full w-full object-contain'
        )}
        autoPlay
        playsInline
        onClick={() => {
          if (showPostPlayback && !hasVideoEnded) {
            setShowPostPlayback(false)
            setCreditsDismissed(true)
            return
          }
          togglePlay()
        }}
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
            if (err.code !== MediaError.MEDIA_ERR_NETWORK) {
              sendPlaybackActivity(
                'playback_error',
                `Error Code ${err.code}: ${err.message || message}`
              )
            }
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
          if (!hasLoggedStartRef.current) {
            hasLoggedStartRef.current = true
            hasLoggedStopRef.current = false
            sendPlaybackActivity('started_playing')
          }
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
        onEnded={() => {
          const videoPos = videoRef.current ? streamStartTime + (videoRef.current.currentTime || 0) : 0
          const finalPos = Math.max(currentMovieTimeRef.current, videoPos, duration || 0)
          if (finalPos > 0) {
            currentMovieTimeRef.current = finalPos
            reportProgressRef.current?.(finalPos, true)
          }
          if (hasLoggedStartRef.current && !hasLoggedStopRef.current) {
            hasLoggedStopRef.current = true
            sendPlaybackActivity('stopped_playing', 'Completed playback', true)
          }
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => { })
          }
          setHasVideoEnded(true)
          setShowPostPlayback(true)
        }}
      />

      <SubtitleOverlay
        videoRef={videoRef}
        mediaFileId={activeMediaFile?.id}
        subtitleTrackId={activeForcedSubtitle?.id}
        subtitleLabel={activeForcedSubtitle ? formatSubtitleTrackLabel(activeForcedSubtitle) : undefined}
        subtitleLang={activeForcedSubtitle?.language || 'en'}
        actualStreamStartTime={streamStartTime}
        isDirectStream={isDirectStream}
        isForced={true}
      />

      <SubtitleOverlay
        videoRef={videoRef}
        mediaFileId={activeMediaFile?.id}
        subtitleTrackId={selectedSubtitle?.id}
        subtitleLabel={selectedSubtitle ? formatSubtitleTrackLabel(selectedSubtitle) : undefined}
        subtitleLang={selectedSubtitle?.language || 'en'}
        actualStreamStartTime={streamStartTime}
        isDirectStream={isDirectStream}
        controlsVisible={showOverlay || !isPlaying || isSeeking || chaptersCarouselOpen}
      />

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
          showOverlay &&
          <motion.div
            className={cn(
              'fixed inset-0 z-30 pointer-events-none',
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
                        <Button
                          ref={(el: HTMLButtonElement | null) => {
                            backFocusRef.current = el
                            backButtonRef.current = el
                          }}
                          type="button"
                          size="icon-lg"
                          variant="ghost"
                          onClick={handleBack}
                          className={cn(
                            "cursor-pointer transition-all",
                            backFocused && "ring-2 ring-white scale-110 bg-white/20 text-white"
                          )}
                        >
                          <ArrowLeft />
                        </Button>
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
                              key={tag.key}
                              className={cn(
                                'border text-xs px-2.5 py-0.5 rounded-sm font-semibold tracking-wide shadow-sm uppercase select-none',
                                tag.accent
                                  ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                                  : 'border-white/20 bg-black/60 text-white/90',
                                tag.dimmed && 'opacity-45'
                              )}
                            >
                              {tag.label}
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

                <div
                  className={cn(
                    "fixed w-full bottom-0 bg-linear-to-t from-black/90 via-black/60 to-transparent grid grid-rows-[1fr_auto] pointer-events-auto transition-[height] duration-200",
                    chaptersCarouselOpen ? "h-auto max-h-[65vh]" : "h-[35vh]"
                  )}
                >
                  <div className="row-start-2 py-10 px-16 grid grid-rows-[1fr_auto] gap-6">
                    {chaptersCarouselOpen && chapters.length > 0 && (
                      <PlayerChaptersCarousel
                        chapters={chapters}
                        currentChapter={currentChapter}
                        focusedChapterIndex={focusedChapterIndex}
                        focusedChapterRange={focusedChapterRange}
                        onFocusChapter={setFocusedChapterIndex}
                        onSelectChapter={handleSelectChapter}
                        onFocusDown={() => chaptersButtonRef.current?.focus()}
                      />
                    )}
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
                      <div className="relative flex-1 flex items-center">
                        <Slider
                          step={10}
                          value={[isSeeking ? seekValue : currentMovieTime]}
                          max={effectiveDuration > 0 ? effectiveDuration : 100}
                          thumbContent={
                            isSeeking ? (
                              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 flex flex-col items-center pointer-events-none select-none z-30">
                                <div className="px-2.5 py-1 rounded bg-black/90 text-white font-mono text-xs tabular-nums shadow-lg border border-white/20 whitespace-nowrap flex flex-col items-center gap-0.5">
                                  {seekDisplayChapter && (
                                    <span className="font-sans text-[11px] text-white/75 max-w-48 truncate">
                                      {seekDisplayChapter.title}
                                    </span>
                                  )}
                                  <span>{formatTime(seekValue)}</span>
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
                            seekValueRef.current = v
                            setSeekValue(v)
                          }}
                          onValueCommitted={(val) => {
                            const raw = Array.isArray(val) ? val[0] : val
                            const v = Math.round(raw / 10) * 10
                            seekTo(v)
                          }}
                        />
                        {effectiveDuration > 0 && chapters.length > 0 && (
                          <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5">
                            {focusedChapterRange && (
                              <div
                                className="absolute -top-0.5 -bottom-0.5 bg-amber-400/90 rounded-full shadow-[0_0_10px_rgba(251,191,36,0.85)] transition-all duration-150"
                                style={{
                                  left: `${focusedChapterRange.leftPct}%`,
                                  width: `${focusedChapterRange.widthPct}%`,
                                }}
                              />
                            )}
                            {chapters.map((ch) => {
                              if (ch.start_seconds <= 0 || ch.start_seconds >= effectiveDuration) return null
                              const leftPct = (ch.start_seconds / effectiveDuration) * 100
                              return (
                                <div
                                  key={ch.index}
                                  className="absolute top-0 bottom-0 w-0.5 bg-white/70 rounded-full"
                                  style={{ left: `${leftPct}%` }}
                                />
                              )
                            })}
                          </div>
                        )}
                      </div>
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
                            Version: {activeMediaFile?.label || activeMediaFile?.resolution_label || activeMediaFile?.resolution || `File #${activeMediaFile?.id}`}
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
                        {(() => {
                          const baseLabel = selectedAudio
                            ? formatAudioTrackLabel(selectedAudio)
                            : 'No Audio Available'
                          if (!isAudioTranscoding || !transcodedAudioLabel) {
                            return <>Audio: {baseLabel}</>
                          }
                          return (
                            <>
                              <span>Audio:</span>{' '}
                              <span className="opacity-50">{baseLabel}</span>
                              <span className="ml-1.5 text-amber-300 font-medium">→ {transcodedAudioLabel}</span>
                            </>
                          )
                        })()}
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
                        Subtitles: {selectedSubtitle ? formatSubtitleTrackLabel(selectedSubtitle) : activeForcedSubtitle ? 'Off (Forced)' : 'Off'}
                      </Button>
                      <SubtitleTrackDialog
                        open={subtitleDialogOpen}
                        onOpenChange={setSubtitleDialogOpen}
                        containerRef={containerRef}
                        subtitleTracks={activeMediaFile?.subtitle_tracks}
                        selectedSubTrackId={selectedSubTrackId}
                        onSelect={handleSelectSubtitle}
                      />

                      {chapters.length > 0 && (
                        <Button
                          variant="ghost"
                          ref={(el: HTMLButtonElement | null) => {
                            chaptersFocusRef.current = el
                            chaptersButtonRef.current = el
                          }}
                          onClick={() => {
                            if (chaptersCarouselOpen) {
                              closeChaptersCarousel(true)
                            } else {
                              openChaptersCarousel()
                            }
                          }}
                          className={cn(
                            "cursor-pointer transition-all max-w-56 min-w-0 overflow-hidden",
                            chaptersCarouselOpen && "bg-white/20 text-white",
                            chaptersFocused && "ring-2 ring-white scale-105 bg-white/20 text-white"
                          )}
                        >
                          <span className="truncate">
                            {currentChapter ? `Chapter: ${currentChapter.title}` : `Chapters (${chapters.length})`}
                          </span>
                        </Button>
                      )}

                      <Button
                        ref={(el: HTMLButtonElement | null) => {
                          fullscreenFocusRef.current = el
                          fullscreenButtonRef.current = el
                        }}
                        variant="ghost"
                        size="icon"
                        onClick={() => toggleFullscreen()}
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
      {playbackError && (
        <ErrorScreen
          title={playbackError.title}
          message={playbackError.message}
          details={playbackError.details}
          onRetry={retryPlayback}
          onSecondary={mediaFiles.length > 1 ? () => setVersionDialogOpen(true) : undefined}
          secondaryLabel="Switch Version"
          onBack={handleBack}
        />
      )}

      <CreditsPrompt
        open={inCreditsStretch}
        controlsVisible={showOverlay || !isPlaying || isSeeking || chaptersCarouselOpen}
        onOpenRecommendations={openRecommendationsFromCredits}
        onWatchCredits={() => setCreditsDismissed(true)}
      />

      <PostPlaybackOverlay
        open={showPostPlayback}
        movieId={search.title_id}
        movieTitle={movieInfo.data?.title || ''}
        backdropUrl={movieInfo.data?.images?.backdrop_url}
        initialReaction={movieInfo.data?.user_reaction ?? null}
        hasMiniPlayer={showPostPlayback && !hasVideoEnded}
        onExpandVideo={() => {
          setShowPostPlayback(false)
          setCreditsDismissed(true)
        }}
        onExitToTitle={replaceWithTitlePreview}
        onSelectSuggestion={(movie) => {
          markNavigatingBack()
          navigate({
            to: '/',
            replace: true,
            search: {
              title_id: movie.id,
            },
          })
        }}
      />
    </div>
  )
}
