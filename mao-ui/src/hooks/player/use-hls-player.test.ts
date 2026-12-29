import { renderHook } from '@testing-library/react'
import type Hls from 'hls.js'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { isWebOS } from '#lib/platform'
import { useHlsPlayer } from './use-hls-player'
import type { PlaybackSessionResponse } from '../../api/generated/types/PlaybackSessionResponse'

const { hlsInstances, MockHls } = vi.hoisted(() => {
  const instances: any[] = []
  const Cls = vi.fn().mockImplementation(function (this: any) {
    this.handlers = new Map<string, Array<(...args: any[]) => void>>()
    this.on = vi.fn((ev: string, fn: (...args: any[]) => void) => {
      const list = this.handlers.get(ev) ?? []
      list.push(fn)
      this.handlers.set(ev, list)
    })
    this.once = vi.fn((ev: string, fn: (...args: any[]) => void) => {
      this.on(ev, fn)
    })
    this.emit = (ev: string, ...args: any[]) => {
      for (const fn of this.handlers.get(ev) ?? []) {
        fn(...args)
      }
    }
    this.loadSource = vi.fn()
    this.attachMedia = vi.fn()
    this.startLoad = vi.fn()
    this.stopLoad = vi.fn()
    this.detachMedia = vi.fn()
    this.recoverMediaError = vi.fn()
    this.destroy = vi.fn()
    instances.push(this)
    return this
  }) as any

  Cls.isSupported = vi.fn(() => true)
  Cls.Events = {
    ERROR: 'hlsError',
    FRAG_LOADING: 'hlsFragLoading',
    FRAG_LOADED: 'hlsFragLoaded',
    MANIFEST_PARSED: 'hlsManifestParsed',
  }
  Cls.ErrorTypes = {
    NETWORK_ERROR: 'networkError',
    MEDIA_ERROR: 'mediaError',
    OTHER_ERROR: 'otherError',
  }
  Cls.ErrorDetails = {
    BUFFER_ADD_CODEC_ERROR: 'bufferAddCodecError',
    MANIFEST_INCOMPATIBLE_CODECS_ERROR: 'manifestIncompatibleCodecsError',
    BUFFER_APPENDING_ERROR: 'bufferAppendingError',
  }

  return { hlsInstances: instances, MockHls: Cls }
})

vi.mock('hls.js', () => ({
  default: MockHls,
}))

vi.mock('#lib/platform', () => ({
  isWebOS: vi.fn(() => false),
}))

describe('useHlsPlayer', () => {
  beforeEach(() => {
    hlsInstances.length = 0
    vi.clearAllMocks()
    MockHls.isSupported.mockReturnValue(true)
  })

  function createVideoEl() {
    const el = document.createElement('video')
    Object.defineProperty(el, 'readyState', { value: 1, configurable: true })
    el.play = vi.fn().mockResolvedValue(undefined)
    el.canPlayType = vi.fn(() => '' as CanPlayTypeResult)
    return el
  }

  function makeOptions(overrides: Partial<Parameters<typeof useHlsPlayer>[0]> = {}) {
    const videoEl = createVideoEl()
    return {
      videoRef: { current: videoEl },
      hlsRef: { current: null as Hls | null },
      hlsUrl: '/api/media/1/hls/master.m3u8?token=t',
      isDirectStream: false,
      playbackSession: {
        stream_id: 's1',
        stream_url: '/api/media/1/hls/master.m3u8',
        start_seconds: 0,
      } as PlaybackSessionResponse,
      isInitialLoadRef: { current: true },
      wasPlayingBeforeSeekRef: { current: false },
      isPlayingRef: { current: false },
      hasUserPausedRef: { current: false },
      isSeekingRef: { current: false },
      pendingSeekTargetRef: { current: null as number | null },
      setCurrentTime: vi.fn(),
      setIsSeeking: vi.fn(),
      setIsBuffering: vi.fn(),
      setIsPlaybackRunning: vi.fn(),
      setIsBackgroundBuffering: vi.fn(),
      setPlaybackError: vi.fn(),
      sendPlaybackActivity: vi.fn(),
      ...overrides,
    }
  }

  it('attaches direct stream, seeks to start_seconds, and plays when ready', () => {
    const opts = makeOptions({
      hlsUrl: '/api/media/1/stream?token=t',
      isDirectStream: true,
      playbackSession: {
        stream_id: 'direct',
        stream_url: '/api/media/1/stream',
        start_seconds: 45,
      } as PlaybackSessionResponse,
    })

    renderHook(() => useHlsPlayer(opts))

    expect(opts.videoRef.current?.src).toContain('/api/media/1/stream?token=t')
    expect(opts.videoRef.current?.currentTime).toBe(45)
    expect(opts.setCurrentTime).toHaveBeenCalledWith(45)
    expect(opts.videoRef.current?.play).toHaveBeenCalled()
  })

  it('initializes Hls.js, handles fragment buffering and fatal errors, and cleans up on unmount', () => {
    const opts = makeOptions({
      isSeekingRef: { current: true },
      pendingSeekTargetRef: { current: 120 },
    })

    const { unmount } = renderHook(() => useHlsPlayer(opts))
    expect(hlsInstances).toHaveLength(1)
    const hls = hlsInstances[0]

    expect(hls.loadSource).toHaveBeenCalledWith('/api/media/1/hls/master.m3u8?token=t')
    expect(hls.attachMedia).toHaveBeenCalledWith(opts.videoRef.current)

    hls.emit(MockHls.Events.FRAG_LOADING)
    expect(opts.setIsBackgroundBuffering).toHaveBeenCalledWith(true)
    hls.emit(MockHls.Events.FRAG_LOADED)
    expect(opts.setIsBackgroundBuffering).toHaveBeenCalledWith(false)
    hls.emit(MockHls.Events.MANIFEST_PARSED)
    expect(opts.videoRef.current?.play).toHaveBeenCalled()

    // Fatal network error -> startLoad
    hls.emit(MockHls.Events.ERROR, 'hlsError', {
      fatal: true,
      type: MockHls.ErrorTypes.NETWORK_ERROR,
      details: 'fragLoadError',
    })
    expect(hls.startLoad).toHaveBeenCalled()

    // Fatal media error -> recoverMediaError
    hls.emit(MockHls.Events.ERROR, 'hlsError', {
      fatal: true,
      type: MockHls.ErrorTypes.MEDIA_ERROR,
      details: 'bufferStalledError',
    })
    expect(hls.recoverMediaError).toHaveBeenCalled()

    // Codec unsupported error -> setPlaybackError + activity
    hls.emit(MockHls.Events.ERROR, 'hlsError', {
      fatal: true,
      type: MockHls.ErrorTypes.MEDIA_ERROR,
      details: MockHls.ErrorDetails.BUFFER_ADD_CODEC_ERROR,
    })
    expect(opts.setPlaybackError).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Unsupported Media Format' })
    )
    expect(opts.sendPlaybackActivity).toHaveBeenCalledWith(
      'playback_error',
      'HLS mediaError: bufferAddCodecError'
    )

    // Other fatal error -> resets seeking state
    hls.emit(MockHls.Events.ERROR, 'hlsError', {
      fatal: true,
      type: MockHls.ErrorTypes.OTHER_ERROR,
      details: 'internalException',
    })
    expect(opts.isSeekingRef.current).toBe(false)
    expect(opts.setIsSeeking).toHaveBeenCalledWith(false)
    expect(opts.pendingSeekTargetRef.current).toBeNull()

    unmount()
    expect(hls.stopLoad).toHaveBeenCalled()
    expect(hls.detachMedia).toHaveBeenCalled()
    expect(hls.destroy).toHaveBeenCalled()
  })

  it('handles native HLS fallback and unsupported HLS when Hls.isSupported is false', () => {
    MockHls.isSupported.mockReturnValue(false)

    // Native HLS supported (e.g. Safari)
    const optsNative = makeOptions()
    ;(optsNative.videoRef.current!.canPlayType as any) = vi.fn(() => 'maybe')
    renderHook(() => useHlsPlayer(optsNative))
    expect(optsNative.videoRef.current?.src).toContain('/api/media/1/hls/master.m3u8?token=t')

    // Neither Hls.js nor native HLS supported
    const optsUnsupported = makeOptions()
    ;(optsUnsupported.videoRef.current!.canPlayType as any) = vi.fn(() => '')
    renderHook(() => useHlsPlayer(optsUnsupported))
    expect(optsUnsupported.setPlaybackError).toHaveBeenCalled()
  })

  it('waits for canplay before calling play() on webOS native HLS and cleans up listener on unmount', () => {
    vi.mocked(isWebOS).mockReturnValue(true)
    try {
      const opts = makeOptions()
      ;(opts.videoRef.current!.canPlayType as any) = vi.fn(() => 'maybe')
      Object.defineProperty(opts.videoRef.current!, 'readyState', { value: 0, configurable: true })

      const { unmount } = renderHook(() => useHlsPlayer(opts))

      expect(opts.videoRef.current?.src).toContain('/api/media/1/hls/master.m3u8?token=t')
      expect(opts.videoRef.current?.play).not.toHaveBeenCalled()

      opts.videoRef.current!.dispatchEvent(new Event('canplay'))
      expect(opts.videoRef.current?.play).toHaveBeenCalledTimes(1)

      // Cleanup before canplay should not call play()
      const opts2 = makeOptions()
      ;(opts2.videoRef.current!.canPlayType as any) = vi.fn(() => 'maybe')
      Object.defineProperty(opts2.videoRef.current!, 'readyState', { value: 0, configurable: true })
      const { unmount: unmount2 } = renderHook(() => useHlsPlayer(opts2))
      unmount2()
      opts2.videoRef.current!.dispatchEvent(new Event('canplay'))
      expect(opts2.videoRef.current?.play).not.toHaveBeenCalled()

      // Already ready (readyState >= 3) plays immediately
      const opts3 = makeOptions()
      ;(opts3.videoRef.current!.canPlayType as any) = vi.fn(() => 'maybe')
      Object.defineProperty(opts3.videoRef.current!, 'readyState', { value: 3, configurable: true })
      renderHook(() => useHlsPlayer(opts3))
      expect(opts3.videoRef.current?.play).toHaveBeenCalledTimes(1)

      unmount()
    } finally {
      vi.mocked(isWebOS).mockReturnValue(false)
    }
  })
})
