import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'

const isWebOSMock = vi.fn(() => false)
vi.mock('#lib/platform', () => ({
  isWebOS: () => isWebOSMock(),
}))

const navigateMock = vi.fn()
const createPlaybackSessionMock = vi.fn()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: () => (opts: any) => {
      const r: any = {
        ...opts,
        options: opts,
        useSearch: () => ({ title_id: 42 }),
        update: () => r,
      }
      return r
    },
    useNavigate: () => navigateMock,
  }
})

const setFocusMock = vi.fn()
const focusableHandlers = new Map<string, any>()
vi.mock('#lib/spatial-navigation', () => ({
  useFocusable: (opts: any) => {
    if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
    return { ref: { current: null }, focused: false, focusKey: opts?.focusKey || 'MOCK' }
  },
  FocusContext: { Provider: ({ children }: any) => children },
  setFocus: (...args: any[]) => setFocusMock(...args),
  doesFocusableExist: () => true,
  getCurrentFocusKey: () => null,
  markNavigatingBack: vi.fn(),
  canGoBackInApp: () => false,
}))

vi.mock('../context/header', () => ({
  useHeaderContext: () => ({ setType: vi.fn() }),
}))

vi.mock('../context/auth', () => ({
  useAuth: () => ({
    token: 'tok',
    activeProfile: { id: 1, subtitle_preferences: {} },
  }),
}))

let mockMovieDataOverride: any = undefined
const subtitleOverlayCalls: any[] = []

vi.mock('../api/generated/hooks/useGetMovieById', () => ({
  useGetMovieById: () => ({
    data: mockMovieDataOverride === undefined ? {
      id: 42,
      title: 'Interstellar',
      runtime: 169,
      media_files: [
        {
          id: 7,
          duration_seconds: 10140,
          video_codec: [{ id: 1, codec: 'HEVC', resolution: '4K' }],
          audio_codec: [
            { id: 2, codec: 'EAC3', channels: '5.1', language: 'en' },
            { id: 3, codec: 'AAC', channels: '2.0', language: 'ja' },
          ],
          subtitle_tracks: [{ id: 3, language: 'en', format: 'srt' }],
          chapters: [{ index: 1, title: 'Opening', start_seconds: 0, end_seconds: 300 }],
        },
        {
          id: 8,
          duration_seconds: 10140,
          video_codec: [{ id: 1, codec: 'H264', resolution: '1080p' }],
          audio_codec: [{ id: 2, codec: 'AAC', channels: '2.0', language: 'en' }],
          subtitle_tracks: [],
          chapters: [],
        },
      ],
    } : mockMovieDataOverride,
  }),
}))

vi.mock('../api/generated/hooks/useUpdateWatchProgress', () => ({
  useUpdateWatchProgress: () => ({ mutate: vi.fn() }),
}))

vi.mock('../api/generated/hooks/useGetMediaFileCredits', () => ({
  useGetMediaFileCredits: () => ({
    data: {
      credits_start_seconds: 9000,
      credits_end_seconds: 9600,
    },
  }),
}))

vi.mock('../api/generated/clients/createPlaybackSession', () => ({
  createPlaybackSession: (...args: any[]) => createPlaybackSessionMock(...args),
}))

vi.mock('../hooks/player/use-hls-player', () => ({
  useHlsPlayer: vi.fn(),
}))

vi.mock('#components/mao/subtitle-overlay', () => ({
  SubtitleOverlay: (props: any) => {
    subtitleOverlayCalls.push(props)
    return null
  },
}))

vi.mock('#components/mao/player/post-playback-overlay', () => ({
  computeMiniPlayerLayout: (vw: number, vh: number) => {
    const targetW = vw >= 640 ? 384 : 288
    const targetH = (targetW * 9) / 16
    const scale = vw > 0 && vh > 0 ? Math.min(targetW / vw, targetH / vh) : 0.25
    return { scale, width: vw * scale, height: vh * scale }
  },
  PostPlaybackOverlay: ({ open, onExpandVideo, onExitToTitle }: any) =>
    open ? (
      <div data-testid="post-playback">
        <button type="button" onClick={onExpandVideo}>Expand</button>
        <button type="button" onClick={onExitToTitle}>ExitTitle</button>
      </div>
    ) : null,
}))

vi.mock('#components/mao/player/credits-prompt', () => ({
  CreditsPrompt: ({ open, onOpenRecommendations, onWatchCredits }: any) =>
    open ? (
      <div data-testid="credits-prompt">
        <button type="button" onClick={onOpenRecommendations}>SkipCredits</button>
        <button type="button" onClick={onWatchCredits}>WatchCredits</button>
      </div>
    ) : null,
}))

vi.mock('#components/mao/player/player-controls-overlay', () => ({
  PlayerControlsOverlay: ({
    title,
    middleContent,
    onBack,
    onTogglePlay,
    onToggleMute,
    onToggleFullscreen,
    onSeekTo,
    onOpenChaptersCarousel,
    onCloseChaptersCarousel,
    onSelectAudio,
    onSelectSubtitle,
    onSelectMediaFile,
  }: any) => (
    <div data-testid="player-overlay">
      <span>{title}</span>
      {middleContent}
      <button type="button" onClick={onBack}>OverlayBack</button>
      <button type="button" onClick={onTogglePlay}>OverlayPlay</button>
      <button type="button" onClick={onToggleMute}>OverlayMute</button>
      <button type="button" onClick={onToggleFullscreen}>OverlayFS</button>
      <button type="button" onClick={() => onSeekTo(600)}>OverlaySeek</button>
      <button type="button" onClick={onOpenChaptersCarousel}>OverlayChaptersOpen</button>
      <button type="button" onClick={() => onCloseChaptersCarousel(true)}>OverlayChaptersClose</button>
      <button type="button" onClick={() => onSelectAudio(3)}>OverlayAudio</button>
      <button type="button" onClick={() => onSelectSubtitle(3)}>OverlaySub</button>
      <button type="button" onClick={() => onSelectMediaFile(8)}>OverlayVersion</button>
    </div>
  ),
}))

import { Route } from './play'

describe('PlayPage', () => {
  it('starts playback session on mount and renders video + controls overlay', async () => {
    const PlayPage = (Route as any).options?.component || (Route as any).component
    expect(PlayPage).toBeTypeOf('function')

    createPlaybackSessionMock.mockReturnValue({
      unwrap: () =>
        Promise.resolve({
          stream_id: 's-1',
          stream_url: '/api/media/7/stream',
          media_file_id: 7,
          start_seconds: 0,
          duration_seconds: 10140,
        }),
    })

    const qc = new QueryClient()
    render(
      <QueryClientProvider client={qc}>
        <PlayPage />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(createPlaybackSessionMock).toHaveBeenCalled()
    })
    expect(screen.getByTestId('player-overlay')).toHaveTextContent('Interstellar')

    const video = document.querySelector('video')!
    expect(video).toBeInTheDocument()
    video.play = vi.fn().mockResolvedValue(undefined)
    video.pause = vi.fn()
    Object.defineProperty(video, 'duration', { value: 10140, configurable: true })
    Object.defineProperty(video, 'currentTime', { value: 50, writable: true, configurable: true })
    Object.defineProperty(video, 'buffered', {
      value: { length: 1, start: () => 0, end: () => 100 },
      configurable: true,
    })

    // Provide resolved session for subsequent seek / audio / version switches
    createPlaybackSessionMock.mockReturnValue({
      unwrap: () =>
        Promise.resolve({
          stream_id: 's-2',
          stream_url: '/api/hls/s-2/master.m3u8',
          media_file_id: 7,
          start_seconds: 600,
          duration_seconds: 10140,
        }),
    })

    video.dispatchEvent(new Event('loadedmetadata'))
    video.dispatchEvent(new Event('durationchange'))
    video.dispatchEvent(new Event('canplay'))
    video.dispatchEvent(new Event('play'))
    video.dispatchEvent(new Event('playing'))
    video.dispatchEvent(new Event('timeupdate'))
    video.dispatchEvent(new Event('seeked'))
    video.dispatchEvent(new Event('pause'))
    video.dispatchEvent(new Event('waiting'))
    video.dispatchEvent(new Event('ended'))

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', keyCode: 39, bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', keyCode: 37, bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'MediaPlayPause', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'MediaFastForward', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'MediaRewind', bubbles: true }))
    document.dispatchEvent(new Event('fullscreenchange'))
    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new CustomEvent('mao:player-back'))

    // Trigger post-playback overlay cleanup
    if (screen.queryByTestId('post-playback')) {
      screen.getByText('Expand').click()
      screen.getByText('ExitTitle').click()
    }

    // Trigger spatial navigation handlers for all PLAYER_* focus keys
    for (const key of [
      'PLAYER_PLAY_PAUSE',
      'PLAYER_BACK',
      'PLAYER_MUTE',
      'PLAYER_VERSION',
      'PLAYER_AUDIO',
      'PLAYER_SUBTITLES',
      'PLAYER_CHAPTERS',
      'PLAYER_FULLSCREEN',
    ]) {
      const h = focusableHandlers.get(key)
      h?.onFocus?.()
      h?.onArrowPress?.('up')
      h?.onArrowPress?.('down')
      h?.onArrowPress?.('left')
      h?.onArrowPress?.('right')
      if (key !== 'PLAYER_BACK') {
        h?.onEnterPress?.()
      }
    }

    // Exercise player control callbacks
    screen.getByText('OverlayPlay').click()
    screen.getByText('OverlayMute').click()
    screen.getByText('OverlayFS').click()
    screen.getByText('OverlaySeek').click()
    screen.getByText('OverlayChaptersOpen').click()
    screen.getByText('OverlayChaptersClose').click()
    screen.getByText('OverlaySub').click()
    await screen.getByText('OverlayAudio').click()
    await waitFor(() => {
      expect(
        createPlaybackSessionMock.mock.calls.some((c) => JSON.stringify(c).includes('"audio_track_id":3'))
      ).toBe(true)
    })

    await screen.getByText('OverlayVersion').click()
    await waitFor(() => {
      expect(
        createPlaybackSessionMock.mock.calls.some((c) => JSON.stringify(c).includes('"media_file_id":8'))
      ).toBe(true)
    })

    screen.getByText('OverlayBack').click()
    expect(navigateMock).toHaveBeenCalled()
  })

  it('shows ErrorScreen when playback session creation fails', async () => {
    const PlayPage = (Route as any).options?.component || (Route as any).component
    createPlaybackSessionMock.mockReturnValueOnce({
      unwrap: () => Promise.reject(new Error('No media found')),
    })

    const qc = new QueryClient()
    render(
      <QueryClientProvider client={qc}>
        <PlayPage />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('No media found')).toBeInTheDocument()
    })

    // Click Retry and Go Back on ErrorScreen
    createPlaybackSessionMock.mockReturnValueOnce({
      unwrap: () => Promise.reject(new Error('Still failing')),
    })
    screen.getByRole('button', { name: /retry/i }).click()
    screen.getByRole('button', { name: /go back/i }).click()
  })

  it('restores focus to PLAYER_PLAY_PAUSE when skip/credits prompt is dismissed', async () => {
    createPlaybackSessionMock.mockReturnValue({
      unwrap: () =>
        Promise.resolve({
          stream_id: 'sess-credits',
          media_file_id: 101,
          stream_url: '/api/media/101/stream',
          audio_track_id: 1,
          subtitle_track_id: null,
          start_time: 0,
        }),
    })

    const PlayPage = (Route as any).options?.component || (Route as any).component
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={qc}>
        <PlayPage />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(createPlaybackSessionMock).toHaveBeenCalled()
    })

    const video = container.querySelector('video')!
    Object.defineProperty(video, 'duration', { value: 9600, writable: true, configurable: true })
    Object.defineProperty(video, 'currentTime', { value: 9050, writable: true, configurable: true })
    video.dispatchEvent(new Event('loadedmetadata'))
    video.dispatchEvent(new Event('playing'))
    video.dispatchEvent(new Event('timeupdate'))

    await waitFor(() => {
      expect(screen.getByTestId('credits-prompt')).toBeInTheDocument()
    })

    setFocusMock.mockClear()
    screen.getByText('WatchCredits').click()

    await waitFor(() => {
      expect(screen.queryByTestId('credits-prompt')).not.toBeInTheDocument()
      expect(setFocusMock).toHaveBeenCalledWith('PLAYER_PLAY_PAUSE')
    })
  })

  it('closes player via handleBack on mao:player-back (Escape/Back) even when canGoBackInApp is false', async () => {
    navigateMock.mockClear()
    createPlaybackSessionMock.mockReturnValue({
      unwrap: () =>
        Promise.resolve({
          stream_id: 'sess-back',
          media_file_id: 101,
          stream_url: '/api/media/101/stream',
          audio_track_id: 1,
          subtitle_track_id: null,
          start_time: 0,
        }),
    })

    const PlayPage = (Route as any).options?.component || (Route as any).component
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <PlayPage />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(createPlaybackSessionMock).toHaveBeenCalled()
    })

    const ev = new CustomEvent('mao:player-back', { cancelable: true })
    window.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(navigateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/title-{$id}',
        params: { id: '42' },
        replace: true,
      })
    )
  })

  it('uses GPU transform on desktop and instant snap on webOS for post-playback mini-player', async () => {
    createPlaybackSessionMock.mockReturnValue({
      unwrap: () =>
        Promise.resolve({
          stream_id: 'sess-mini',
          media_file_id: 101,
          stream_url: '/api/media/101/stream',
          audio_track_id: 1,
          subtitle_track_id: null,
          start_time: 0,
          segments: [{ type: 'credits', start_seconds: 9000, end_seconds: 10140 }],
        }),
    })

    const PlayPage = (Route as any).options?.component || (Route as any).component
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    // Desktop: GPU transform only, no transition-all
    isWebOSMock.mockReturnValue(false)
    const { container, unmount } = render(
      <QueryClientProvider client={qc}>
        <PlayPage />
      </QueryClientProvider>
    )
    await waitFor(() => {
      expect(createPlaybackSessionMock).toHaveBeenCalled()
    })
    const desktopVideo = container.querySelector('video')!
    expect(desktopVideo.className).toContain('transition-transform')
    expect(desktopVideo.className).not.toContain('transition-all')

    Object.defineProperty(desktopVideo, 'duration', { value: 9500, writable: true, configurable: true })
    Object.defineProperty(desktopVideo, 'currentTime', { value: 9050, writable: true, configurable: true })
    desktopVideo.dispatchEvent(new Event('loadedmetadata'))
    desktopVideo.dispatchEvent(new Event('playing'))
    desktopVideo.dispatchEvent(new Event('timeupdate'))

    await waitFor(() => {
      expect(screen.getByTestId('credits-prompt')).toBeInTheDocument()
    })
    screen.getByText('SkipCredits').click()

    await waitFor(() => {
      expect(desktopVideo.style.transform).toContain('translate3d(-32px, 24px, 0)')
      expect(desktopVideo.style.transform).toContain('scale(')
      expect(desktopVideo.style.borderRadius).toContain('var(--radius-xl)')
    })
    unmount()

    // webOS TV: instant snap (transition-none), no GPU scale animation
    isWebOSMock.mockReturnValue(true)
    const { container: tvContainer } = render(
      <QueryClientProvider client={qc}>
        <PlayPage />
      </QueryClientProvider>
    )
    await waitFor(() => {
      expect(tvContainer.querySelector('video')).toBeTruthy()
    })
    const tvVideo = tvContainer.querySelector('video')!
    expect(tvVideo.className).toContain('transition-none')
    expect(tvVideo.className).not.toContain('transition-all')
    expect(tvVideo.style.transform).toBe('')
    isWebOSMock.mockReturnValue(false)
  })

  it('focuses chapter card and does not steal focus to PLAYER_PLAY_PAUSE when opening chapters carousel', async () => {
    createPlaybackSessionMock.mockReturnValue({
      unwrap: () =>
        Promise.resolve({
          stream_id: 'sess-chap',
          media_file_id: 101,
          stream_url: '/api/media/101/stream',
          audio_track_id: 1,
          subtitle_track_id: null,
          start_time: 0,
        }),
    })

    const PlayPage = (Route as any).options?.component || (Route as any).component
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <PlayPage />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(createPlaybackSessionMock).toHaveBeenCalled()
    })

    setFocusMock.mockClear()
    screen.getByText('OverlayChaptersOpen').click()

    await waitFor(() => {
      expect(setFocusMock).toHaveBeenCalledWith('PLAYER_CHAPTER_1')
    })
    expect(setFocusMock).not.toHaveBeenCalledWith('PLAYER_PLAY_PAUSE')
  })

  it('auto-hides overlay after 4s while playing when opened without focus movement', async () => {
    createPlaybackSessionMock.mockReturnValue({
      unwrap: () =>
        Promise.resolve({
          stream_id: 'sess-autohide',
          media_file_id: 101,
          stream_url: '/api/media/101/stream',
          audio_track_id: 1,
          subtitle_track_id: null,
          start_time: 0,
        }),
    })

    const PlayPage = (Route as any).options?.component || (Route as any).component
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={qc}>
        <PlayPage />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(createPlaybackSessionMock).toHaveBeenCalled()
    })

    const video = container.querySelector('video')!
    video.dispatchEvent(new Event('playing'))
    video.dispatchEvent(new Event('timeupdate'))

    // Wait a tick for effects, then switch to fake timers
    await waitFor(() => {
      expect(container.querySelector('.relative.w-screen')).toBeTruthy()
    })

    // Trigger overlay via mousemove on root container (sets mouseMoved=true)
    const root = container.firstElementChild as HTMLElement
    vi.useFakeTimers()
    try {
      act(() => {
        root.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))
      })
      expect(root.className).toContain('cursor-default')
      act(() => {
        vi.advanceTimersByTime(4100)
      })
      expect(root.className).toContain('cursor-none')
    } finally {
      vi.useRealTimers()
    }
  })

  it('passes session media_file_id and subtitle_track_id to SubtitleOverlay before movieInfo resolves', async () => {
    subtitleOverlayCalls.length = 0
    mockMovieDataOverride = null
    createPlaybackSessionMock.mockReturnValue({
      unwrap: () =>
        Promise.resolve({
          stream_id: 'sess-sub',
          media_file_id: 101,
          stream_url: '/api/media/101/stream',
          audio_track_id: 1,
          subtitle_track_id: 5,
          start_time: 0,
        }),
    })

    const PlayPage = (Route as any).options?.component || (Route as any).component
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    try {
      render(
        <QueryClientProvider client={qc}>
          <PlayPage />
        </QueryClientProvider>
      )

      await waitFor(() => {
        const userSubCall = [...subtitleOverlayCalls].reverse().find((c) => !c.isForced)
        expect(userSubCall?.mediaFileId).toBe(101)
        expect(userSubCall?.subtitleTrackId).toBe(5)
      })
    } finally {
      mockMovieDataOverride = undefined
    }
  })

  it('pauses video on back and releases media element src on unmount for fast TV exit', async () => {
    createPlaybackSessionMock.mockReturnValue({
      unwrap: () =>
        Promise.resolve({
          stream_id: 'sess-tv-exit',
          media_file_id: 101,
          stream_url: '/api/media/101/stream',
          audio_track_id: 1,
          subtitle_track_id: null,
          start_time: 0,
        }),
    })

    const PlayPage = (Route as any).options?.component || (Route as any).component
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container, unmount } = render(
      <QueryClientProvider client={qc}>
        <PlayPage />
      </QueryClientProvider>
    )

    await waitFor(() => {
      expect(createPlaybackSessionMock).toHaveBeenCalled()
    })

    const video = container.querySelector('video')!
    video.setAttribute('src', 'blob:http://localhost/test')
    const pauseSpy = vi.spyOn(video, 'pause').mockImplementation(() => {})
    const loadSpy = vi.spyOn(video, 'load').mockImplementation(() => {})

    screen.getByText('OverlayBack').click()
    expect(pauseSpy).toHaveBeenCalled()

    unmount()
    expect(video.hasAttribute('src')).toBe(false)
    expect(loadSpy).toHaveBeenCalled()
  })
})
