import { createFileRoute, useNavigate, type ErrorComponentProps } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useHeaderContext } from '../context/header'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { useAuth } from '../context/auth'
import { useUpdateWatchProgress } from '../api/generated/hooks/useUpdateWatchProgress'
import { useUpdateEpisodeWatchProgress } from '../api/generated/hooks/useUpdateEpisodeWatchProgress'
import { createPlaybackSession } from '../api/generated/clients/createPlaybackSession'
import { createEpisodePlaybackSession } from '../api/generated/clients/createEpisodePlaybackSession'
import { useGetEpisodeById } from '../api/generated/hooks/useGetEpisodeById'
import { useGetShowSeason } from '../api/generated/hooks/useGetShowSeason'
import type { PlaybackSessionResponse } from '../api/generated/types/PlaybackSessionResponse'
import { Loader2 } from 'lucide-react'
import { cn } from 'cn'
import Hls from 'hls.js'
import { AnimatePresence, motion } from 'motion/react'
import { isWebOS } from '#lib/platform'
import { useFocusable, setFocus, doesFocusableExist, getCurrentFocusKey, markNavigatingBack, canGoBackInApp } from '#lib/spatial-navigation'
import { z } from 'zod'
import { ErrorScreen, extractErrorMessage } from '#components/error-screen'
import { useGetMovieById } from '../api/generated/hooks/useGetMovieById'
import { getCachedClientPlaybackCapabilities, getClientPlaybackCapabilities } from '#lib/media-capabilities'
import { SubtitleOverlay } from '#components/mao/subtitle-overlay'
import { computeMiniPlayerLayout, PostPlaybackOverlay } from '#components/mao/player/post-playback-overlay'
import { CreditsPrompt } from '#components/mao/player/credits-prompt'
import { PlayerControlsOverlay } from '#components/mao/player/player-controls-overlay'
import { useGetMediaFileCredits } from '../api/generated/hooks/useGetMediaFileCredits'
import { formatSubtitleTrackLabel, formatTime, resolveStreamStartTime, selectForcedSubtitleTrack } from '#lib/player-formatting'
import { usePlaybackActivity } from '../hooks/player/use-playback-activity'
import { useHlsPlayer } from '../hooks/player/use-hls-player'
import {
  getPlaybackFromStartOptionAtomic,
  getPlaybackMediaIdAtomic,
  getPlaybackStartAtAtomic,
} from '../utils/playback-helpers'
import type { CreatePlaybackSessionRequest } from '../api/generated/types/CreatePlaybackSessionRequest'
import { onMaoEvent } from '#lib/events'

const playSearchSchema = z.object({
  title_id: z.coerce.number(),
  episode_id: z.coerce.number().optional(),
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
      navigate({
        to: '/title-{$id}',
        params: {
          id: `${params.title_id}`,
        },
        replace: true,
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
  const isEpisode = Boolean(search.episode_id)
  const movieInfo = useGetMovieById(
    { path: { id: search.title_id } },
    {
      query: {
        enabled: !isEpisode,
        retry: (count, err: any) => {
          if (err?.status === 404) return false
          return count < 2
        },
      },
    },
  )
  const episodeInfo = useGetEpisodeById(
    { path: { id: search.episode_id ?? 0 } },
    {
      query: {
        enabled: isEpisode,
        retry: (count, err: any) => {
          if (err?.status === 404) return false
          return count < 2
        },
      },
    },
  )
  const episodeDisplayTitle = episodeInfo.data
    ? episodeInfo.data.name
    : undefined
  const seasonInfo = useGetShowSeason(
    {
      path: {
        id: episodeInfo.data?.show_id ?? 0,
        seasonNumber: episodeInfo.data?.season_number ?? 1,
      },
    },
    { query: { enabled: isEpisode && Boolean(episodeInfo.data?.show_id) } }
  )

  const nextEpisode = useMemo(() => {
    if (!isEpisode || !episodeInfo.data || !seasonInfo.data?.episodes) return null
    return (
      seasonInfo.data.episodes.find(
        (ep) => ep.episode_number === episodeInfo.data!.episode_number + 1
      ) ?? null
    )
  }, [isEpisode, episodeInfo.data, seasonInfo.data?.episodes])

  const activeTitle = isEpisode ? episodeDisplayTitle : movieInfo.data?.title
  const activeDescription = isEpisode && episodeInfo.data ? `${episodeInfo.data.show_name ? episodeInfo.data?.show_name + " -" : ""} Season ${episodeInfo.data.season_number}, Episode ${episodeInfo.data.episode_number}`.trim() : undefined
  useDocumentTitle(activeTitle ? `Playing ${activeTitle}` : 'Player')

  const navigate = useNavigate({ from: Route.fullPath })

  const [playbackSession, setPlaybackSession] = useState<PlaybackSessionResponse | null>(null)
  const [showPostPlayback, setShowPostPlayback] = useState(false)
  const [hasVideoEnded, setHasVideoEnded] = useState(false)
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1920,
    height: typeof window !== 'undefined' ? window.innerHeight : 1080,
  }))
  const isMiniPlayerActive = showPostPlayback && !hasVideoEnded
  const isTvDevice = isWebOS()
  const desktopMiniLayout = useMemo(
    () => computeMiniPlayerLayout(viewportSize.width, viewportSize.height),
    [viewportSize.width, viewportSize.height]
  )

  useEffect(() => {
    if (isTvDevice || !isMiniPlayerActive) return
    const syncViewport = () => {
      setViewportSize({ width: window.innerWidth, height: window.innerHeight })
    }
    syncViewport()
    window.addEventListener('resize', syncViewport)
    return () => window.removeEventListener('resize', syncViewport)
  }, [isTvDevice, isMiniPlayerActive])
  const [creditsDismissed, setCreditsDismissed] = useState(false)
  const [introDismissed, setIntroDismissed] = useState(false)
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
        const session = search.episode_id
          ? await createEpisodePlaybackSession({
            path: { id: search.episode_id },
            body: body ?? {},
            signal: controller.signal,
          }).unwrap()
          : await createPlaybackSession({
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
  const fromStartRef = useRef<boolean | null>(null)
  const startAtRef = useRef<number | null | undefined>(undefined)
  const mediaIdRef = useRef<number | null | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    setPlaybackSession(null)
    setPlaybackError(null)
    setIsBuffering(true)
    setCurrentTime(0)
    setStreamStartTime(0)

    const startSession = async () => {
      if (fromStartRef.current === null) {
        fromStartRef.current = getPlaybackFromStartOptionAtomic()
      }
      if (startAtRef.current === undefined) {
        startAtRef.current = getPlaybackStartAtAtomic()
      }
      if (mediaIdRef.current === undefined) {
        mediaIdRef.current = getPlaybackMediaIdAtomic()
      }
      try {
        const body: CreatePlaybackSessionRequest = {
          capabilities: await getClientPlaybackCapabilities(),
        }
        if (mediaIdRef.current !== null) body.media_file_id = mediaIdRef.current
        if (startAtRef.current !== null) body.start_seconds = startAtRef.current
        if (fromStartRef.current) {
          console.log("From the beginning!")
          body.from_start = true
          body.start_seconds = 0
        }

        const session = search.episode_id
          ? await createEpisodePlaybackSession({
            path: { id: search.episode_id },
            body,
          }).unwrap()
          : await createPlaybackSession({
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
  }, [search.title_id, search.episode_id])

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
  const mediaFiles = (isEpisode ? episodeInfo.data?.media_files : movieInfo.data?.media_files) || []
  const activeMediaFile = (playbackSession?.media_file_id ? mediaFiles.find((m) => m.id === playbackSession.media_file_id) : undefined) || mediaFiles[0]
  const selectedMediaId = activeMediaFile?.id || playbackSession?.media_file_id || mediaIdRef.current || undefined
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
        enabled: Boolean(
          selectedMediaId &&
          playbackSession &&
          playbackSession.segments == null
        ),
        refetchInterval: (query) => (query.state.data?.status === 'pending' ? 5000 : false),
      },
    }
  )

  const segments = playbackSession?.segments ?? creditsQuery.data?.segments ?? []
  const introSegment = segments.find((s) => s.type === 'intro')
  const creditsSegment = segments.find((s) => s.type === 'credits')
  const creditsStartSeconds =
    creditsSegment?.start_seconds ??
    creditsQuery.data?.credits_start_seconds ??
    null
  const creditsEndSeconds =
    creditsSegment?.end_seconds ??
    creditsQuery.data?.credits_end_seconds ??
    null

  const { hasLoggedStartRef, hasLoggedStopRef, sendPlaybackActivity } = usePlaybackActivity({
    titleId: search.title_id,
    mediaFileId: selectedMediaId,
    token,
  })

  const selectedAudioTrackId = playbackSession?.audio_track_id ?? activeMediaFile?.audio_tracks?.[0]?.id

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
  const fallbackDuration = (activeMediaFile as any)?.duration_seconds || (((isEpisode ? episodeInfo.data?.runtime : movieInfo.data?.runtime) || 0) * 60) || 0
  const [duration, setDuration] = useState<number>(fallbackDuration)
  const effectiveDuration = fallbackDuration > 0 ? fallbackDuration : (isFinite(duration) && duration > 0 ? duration : 0)

  // Actual current movie playback timestamp
  const currentMovieTime = Math.min(effectiveDuration > 0 ? effectiveDuration : Infinity, streamStartTime + currentTime)

  const prevInSkipPromptRef = useRef(false)
  const canShowSkipPrompt = Boolean(
    playbackSession &&
    !showPostPlayback &&
    !playbackError &&
    !isSeeking &&
    (!isBuffering || prevInSkipPromptRef.current)
  )

  const inIntroStretch = Boolean(
    canShowSkipPrompt &&
    !introDismissed &&
    introSegment != null &&
    introSegment.end_seconds != null &&
    currentMovieTime >= (introSegment.start_seconds ?? 0) &&
    currentMovieTime < introSegment.end_seconds
  )

  const inCreditsStretch = Boolean(
    canShowSkipPrompt &&
    !creditsDismissed &&
    creditsStartSeconds != null &&
    currentMovieTime >= creditsStartSeconds &&
    (creditsEndSeconds == null || currentMovieTime < creditsEndSeconds)
  )

  const activeSkipMode: 'intro' | 'credits' | null = inCreditsStretch
    ? 'credits'
    : inIntroStretch
      ? 'intro'
      : null
  const inSkipPrompt = activeSkipMode !== null

  useEffect(() => {
    if (introDismissed && introSegment != null && currentMovieTime < (introSegment.start_seconds ?? 0) - 5) {
      setIntroDismissed(false)
    }
  }, [introDismissed, introSegment, currentMovieTime])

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
  const updateEpisodeProgressMutation = useUpdateEpisodeWatchProgress({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({
          predicate: (query) => {
            const key = query.queryKey?.[0] as any
            return typeof key?.url === 'string' && (key.url === '/api/home' || key.url.startsWith('/api/shows'))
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

      if (search.episode_id) {
        updateEpisodeProgressMutation.mutate({
          path: { episodeId: search.episode_id },
          body: {
            movie_id: search.title_id,
            media_file_id: selectedMediaId,
            position_seconds: posInt,
            duration_seconds: Math.floor(effectiveDuration),
            audio_track_id: audioToReport ?? null,
            subtitle_track_id: subToReport ?? null,
          },
        })
        return
      }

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
    [selectedMediaId, effectiveDuration, search.title_id, search.episode_id, updateProgressMutation, updateEpisodeProgressMutation]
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
  const selectedAudio = activeMediaFile?.audio_tracks?.find((a) => a.id === selectedAudioTrackId) || activeMediaFile?.audio_tracks?.[0]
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
    playbackAbortRef.current?.abort()
    playbackAbortRef.current = null
    if (videoRef.current) {
      videoRef.current.pause()
    }
    if (hlsRef.current) {
      hlsRef.current.stopLoad()
    }
    if (currentMovieTimeRef.current > 0) {
      reportProgressRef.current?.(currentMovieTimeRef.current, true)
    }
    if (canGoBackInApp()) {
      window.history.back()
    } else {
      if (search.episode_id) {
        navigate({
          to: '/show-{$show_id}',
          replace: true,
          params: {
            show_id: `${search.title_id}`,
          },
        })
      }
      else {
        navigate({
          to: '/title-{$id}',
          params: {
            id: `${search.title_id}`,
          },
          replace: true,
        })
      }
    }
  }, [navigate, search.title_id, search.episode_id])

  const replaceWithTitlePreview = useCallback(() => {
    markNavigatingBack()
    navigate({
      to: '/title-{$id}',
      params: {
        id: `${search.title_id}`,
      },
      replace: true,
    })
  }, [navigate, search.title_id, search.episode_id])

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

  // Overlay inactivity auto-hide handler (starts 4s timer after inactivity; stays open during dialogs/seeking/pause/chapters/errors/long buffering)
  useEffect(() => {
    if (!isPlaying || isDialogOpen || isSeeking || showPostPlayback || chaptersCarouselOpen || Boolean(playbackError) || isLongBuffering) {
      if ((isPlaybackRunning && !isPlaying) || isDialogOpen || isSeeking || chaptersCarouselOpen) {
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

    if (mouseMoved) {
      scheduleOverlayHide()
    }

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
  }, [isPlaying, isPlaybackRunning, isDialogOpen, isSeeking, showPostPlayback, chaptersCarouselOpen, playbackError, isLongBuffering, mouseMoved])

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

  useHlsPlayer({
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
  })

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
    isFocusBoundary: !showPostPlayback && !inSkipPrompt,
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
  }, [chapters, currentChapter])

  const closeChaptersCarousel = useCallback((resumeIfPlaying = true) => {
    setChaptersCarouselOpen(false)
    setFocusedChapterIndex(null)
    if (resumeIfPlaying && wasPlayingBeforeChaptersRef.current && videoRef.current) {
      videoRef.current.play().catch(() => { })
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
      if (!inSkipPrompt) {
        setFocus('PLAYER_PLAY_PAUSE')
        playButtonRef.current?.focus()
      }
      return
    }

    // 2. When overlay becomes visible again:
    if (!wasVisible && showOverlay && !isDialogOpen && !playbackError && !inSkipPrompt && !chaptersCarouselOpen) {
      const timer = setTimeout(() => {
        setFocus('PLAYER_PLAY_PAUSE')
        playButtonRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [showOverlay, isDialogOpen, playbackError, inSkipPrompt, showPostPlayback, chaptersCarouselOpen])

  // Restore focus to Play/Pause when skip intro/credits prompt closes (dismiss, skip, Back, or end)
  useEffect(() => {
    const wasInSkipPrompt = prevInSkipPromptRef.current
    prevInSkipPromptRef.current = inSkipPrompt
    if (wasInSkipPrompt && !inSkipPrompt && !showPostPlayback && !isDialogOpen && !playbackError) {
      const timer = setTimeout(() => {
        setFocus('PLAYER_PLAY_PAUSE')
        playButtonRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [inSkipPrompt, showPostPlayback, isDialogOpen, playbackError])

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
    const wasOpen = prevChaptersOpenRef.current
    prevChaptersOpenRef.current = chaptersCarouselOpen
    if (!wasOpen && chaptersCarouselOpen) {
      const targetIdx = focusedChapterIndex ?? currentChapter?.index ?? chapters[0]?.index
      if (targetIdx === undefined) return
      let cancelled = false
      let timer: ReturnType<typeof setTimeout> | null = null
      const raf = window.requestAnimationFrame(() => {
        if (cancelled) return
        setFocus(`PLAYER_CHAPTER_${targetIdx}`)
        timer = setTimeout(() => {
          if (!cancelled) {
            setFocus(`PLAYER_CHAPTER_${targetIdx}`)
          }
        }, 50)
      })
      return () => {
        cancelled = true
        window.cancelAnimationFrame(raf)
        if (timer) clearTimeout(timer)
      }
    }
    if (wasOpen && !chaptersCarouselOpen) {
      const timer = setTimeout(() => {
        setFocus('PLAYER_CHAPTERS')
        chaptersButtonRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [chaptersCarouselOpen, focusedChapterIndex, currentChapter, chapters])

  // Dismiss open dialogs or chapters carousel on mao:close-dialog (e.g. TV remote Back button)
  useEffect(() => {
    const handleClose = () => {
      if (chaptersCarouselOpen) closeChaptersCarousel(true)
    }
    return onMaoEvent('mao:close-dialog', handleClose)
  }, [chaptersCarouselOpen, closeChaptersCarousel])

  useEffect(() => {
    const video = videoRef.current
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
      if (video) {
        video.pause()
        if (video.hasAttribute('src')) {
          video.removeAttribute('src')
          video.load()
        }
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

      if (isDialogOpen) {
        if (keyCode === 461 || e.key === 'Escape' || e.key === 'Back') {
          e.preventDefault()
          e.stopPropagation()
          if (audioDialogOpen) setAudioDialogOpen(false)
          if (subtitleDialogOpen) setSubtitleDialogOpen(false)
          if (versionDialogOpen) setVersionDialogOpen(false)
        }
        return
      }

      if (playbackError) {
        if (keyCode === 461 || e.key === 'Escape' || e.key === 'Back') {
          e.preventDefault()
          e.stopPropagation()
          handleBack()
          return
        }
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
      if (wasOverlayHidden && !inSkipPrompt) {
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
        if (inIntroStretch) {
          setIntroDismissed(true)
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
      const activeFocusKey = getCurrentFocusKey()
      const isControlButtonFocused =
        !!activeFocusKey &&
        activeFocusKey.startsWith('PLAYER_') &&
        activeFocusKey !== 'PLAYER_PLAY_PAUSE'
      if (
        (e.key === 'k' ||
          e.key === 'MediaPlayPause' ||
          keyCode === 179 ||
          (e.key === ' ' && !isControlButtonFocused) ||
          (wasOverlayHidden && (e.key === 'Enter' || keyCode === 13))) &&
        !activeFocusKey?.startsWith('CREDITS_PROMPT_')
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
      e.preventDefault()
      if (isDialogOpen) {
        if (audioDialogOpen) setAudioDialogOpen(false)
        if (subtitleDialogOpen) setSubtitleDialogOpen(false)
        if (versionDialogOpen) setVersionDialogOpen(false)
        return
      }
      if (chaptersCarouselOpen) {
        closeChaptersCarousel(true)
        return
      }
      if (inCreditsStretch) {
        setCreditsDismissed(true)
        return
      }
      if (inIntroStretch) {
        setIntroDismissed(true)
        return
      }
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => { })
        return
      }
      handleBack()
    }

    const pb_ev_cleanup = onMaoEvent('mao:player-back', handlePlayerBack)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      pb_ev_cleanup();
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [effectiveDuration, isPlaying, isDialogOpen, audioDialogOpen, subtitleDialogOpen, versionDialogOpen, isSeeking, seekValue, currentMovieTime, showOverlay, showPostPlayback, inSkipPrompt, inIntroStretch, inCreditsStretch, chaptersCarouselOpen, closeChaptersCarousel, handleBack])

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
          isTvDevice
            ? cn(
                'transition-none',
                isMiniPlayerActive
                  ? 'fixed top-6 right-8 z-60 aspect-video w-72 cursor-pointer rounded-xl border border-white/20 bg-black object-contain shadow-2xl sm:w-96'
                  : 'fixed inset-0 h-screen w-screen object-contain'
              )
            : cn(
                'fixed inset-0 h-screen w-screen origin-top-right object-contain transition-transform duration-300 ease-out will-change-transform',
                isMiniPlayerActive && 'z-60 cursor-pointer bg-black overflow-hidden'
              )
        )}
        style={
          isTvDevice
            ? undefined
            : {
                transform: isMiniPlayerActive
                  ? `translate3d(-32px, 24px, 0) scale(${desktopMiniLayout.scale})`
                  : 'translate3d(0, 0, 0) scale(1)',
                borderRadius: isMiniPlayerActive
                  ? `calc(var(--radius-xl) / ${desktopMiniLayout.scale})`
                  : '0px',
              }
        }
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
          // Browsers fire stalled during normal buffered playback when download pauses.
          // Only surface buffering if video actually lacks future data to keep playing.
          const v = videoRef.current
          if (!v || v.readyState < 3) {
            setIsBuffering(true)
          }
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

      {!showPostPlayback && (
        <SubtitleOverlay
          videoRef={videoRef}
          mediaFileId={selectedMediaId}
          subtitleTrackId={activeForcedSubtitle?.id}
          subtitleLabel={activeForcedSubtitle ? formatSubtitleTrackLabel(activeForcedSubtitle) : undefined}
          subtitleLang={activeForcedSubtitle?.language || 'en'}
          actualStreamStartTime={streamStartTime}
          isDirectStream={isDirectStream}
          controlsVisible={showOverlay || !isPlaying || isSeeking || chaptersCarouselOpen}
          isForced={true}
        />
      )}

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

      <PlayerControlsOverlay
        showOverlay={showOverlay}
        middleContent={
          <>
            {!showPostPlayback && (
              <SubtitleOverlay
                videoRef={videoRef}
                mediaFileId={selectedMediaId}
                subtitleTrackId={selectedSubtitle?.id ?? (rawSelectedSubtitle ? undefined : selectedSubTrackId)}
                subtitleLabel={selectedSubtitle ? formatSubtitleTrackLabel(selectedSubtitle) : undefined}
                subtitleLang={selectedSubtitle?.language || 'en'}
                actualStreamStartTime={streamStartTime}
                isDirectStream={isDirectStream}
                inStagingContainer={true}
              />
            )}
            <CreditsPrompt
              open={inSkipPrompt}
              mode={activeSkipMode ?? 'credits'}
              inStagingContainer={true}
              onOpenRecommendations={() => {
                if (activeSkipMode === 'intro') {
                  if (introSegment?.end_seconds != null) {
                    seekTo(introSegment.end_seconds)
                  }
                  setIntroDismissed(true)
                  return
                }
                openRecommendationsFromCredits()
              }}
              onWatchCredits={() => {
                if (activeSkipMode === 'intro') {
                  setIntroDismissed(true)
                  return
                }
                setCreditsDismissed(true)
              }}
            />
          </>
        }
        playerFocusKey={playerFocusKey}
        playerFocusRef={playerFocusRef}
        containerRef={containerRef}
        videoRef={videoRef}
        title={activeTitle}
        description={activeDescription}
        releaseDate={movieInfo.data?.release_date}
        streamTags={streamTags}
        showTopRightBuffering={showTopRightBuffering}
        isPlaying={isPlaying}
        isSeeking={isSeeking}
        seekValue={seekValue}
        currentMovieTime={currentMovieTime}
        effectiveDuration={effectiveDuration}
        isMuted={isMuted}
        isFullscreen={isFullscreen}
        chapters={chapters}
        currentChapter={currentChapter}
        seekDisplayChapter={seekDisplayChapter}
        chaptersCarouselOpen={chaptersCarouselOpen}
        focusedChapterIndex={focusedChapterIndex}
        focusedChapterRange={focusedChapterRange}
        mediaFiles={mediaFiles}
        activeMediaFile={activeMediaFile}
        selectedMediaId={selectedMediaId}
        selectedAudio={selectedAudio}
        selectedAudioTrackId={selectedAudioTrackId}
        isAudioTranscoding={isAudioTranscoding}
        transcodedAudioLabel={transcodedAudioLabel}
        selectedSubtitle={selectedSubtitle}
        activeForcedSubtitle={activeForcedSubtitle}
        selectedSubTrackId={selectedSubTrackId}
        audioDialogOpen={audioDialogOpen}
        subtitleDialogOpen={subtitleDialogOpen}
        versionDialogOpen={versionDialogOpen}
        isSeekingRef={isSeekingRef}
        isPlayingRef={isPlayingRef}
        wasPlayingBeforeSeekRef={wasPlayingBeforeSeekRef}
        seekValueRef={seekValueRef}
        backFocusRef={backFocusRef}
        backButtonRef={backButtonRef}
        backFocused={backFocused}
        playFocusRef={playFocusRef}
        playButtonRef={playButtonRef}
        playFocused={playFocused}
        muteFocusRef={muteFocusRef}
        muteButtonRef={muteButtonRef}
        muteFocused={muteFocused}
        versionFocusRef={versionFocusRef}
        versionButtonRef={versionButtonRef}
        versionFocused={versionFocused}
        audioFocusRef={audioFocusRef}
        audioButtonRef={audioButtonRef}
        audioFocused={audioFocused}
        subFocusRef={subFocusRef}
        subButtonRef={subButtonRef}
        subFocused={subFocused}
        chaptersFocusRef={chaptersFocusRef}
        chaptersButtonRef={chaptersButtonRef}
        chaptersFocused={chaptersFocused}
        fullscreenFocusRef={fullscreenFocusRef}
        fullscreenButtonRef={fullscreenButtonRef}
        fullscreenFocused={fullscreenFocused}
        onBack={handleBack}
        onTogglePlay={togglePlay}
        onToggleMute={toggleMute}
        onToggleFullscreen={() => toggleFullscreen()}
        onSeekTo={seekTo}
        setIsSeeking={setIsSeeking}
        setSeekValue={setSeekValue}
        setFocusedChapterIndex={setFocusedChapterIndex}
        onSelectChapter={handleSelectChapter}
        onOpenChaptersCarousel={openChaptersCarousel}
        onCloseChaptersCarousel={closeChaptersCarousel}
        setAudioDialogOpen={setAudioDialogOpen}
        setSubtitleDialogOpen={setSubtitleDialogOpen}
        setVersionDialogOpen={setVersionDialogOpen}
        onSelectAudio={handleSelectAudio}
        onSelectSubtitle={handleSelectSubtitle}
        onSelectMediaFile={handleSelectMediaFile}
      />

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

      <PostPlaybackOverlay
        open={showPostPlayback}
        movieId={search.title_id}
        isEpisode={isEpisode}
        movieTitle={activeTitle || ''}
        backdropUrl={isEpisode ? episodeInfo.data?.still_url : movieInfo.data?.images?.backdrop_url}
        initialReaction={isEpisode ? null : (movieInfo.data?.user_reaction ?? null)}
        nextEpisode={nextEpisode}
        onPlayNextEpisode={(epId) => {
          fromStartRef.current = null
          setShowPostPlayback(false)
          setHasVideoEnded(false)
          void navigate({
            to: '/play',
            replace: true,
            search: {
              title_id: episodeInfo.data?.show_id ?? search.title_id,
              episode_id: epId,
            },
          })
        }}
        hasMiniPlayer={isMiniPlayerActive}
        miniPlayerSize={isTvDevice ? undefined : { width: desktopMiniLayout.width, height: desktopMiniLayout.height }}
        onExpandVideo={() => {
          setShowPostPlayback(false)
          setCreditsDismissed(true)
        }}
        onExitToTitle={replaceWithTitlePreview}
        onSelectSuggestion={(movie) => {
          markNavigatingBack()
          navigate({
            to: '/title-{$id}',
            params: {
              id: `${movie.id}`,
            },
            replace: true,
          })
        }}
      />
    </div>
  )
}
