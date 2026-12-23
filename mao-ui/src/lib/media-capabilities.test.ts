import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

describe('media-capabilities', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('probes MediaSource and decodingInfo and caches results', async () => {
    vi.stubGlobal('MediaSource', {
      isTypeSupported: vi.fn((mime: string) => mime.includes('avc1') || mime.includes('ec-3') || mime.includes('mp4a.40.2')),
    })
    Object.defineProperty(navigator, 'mediaCapabilities', {
      configurable: true,
      value: {
        decodingInfo: vi.fn(async ({ audio }: { audio: { contentType: string; channels: string } }) => ({
          supported: audio.contentType.includes('ec-3') ? audio.channels === '6' : audio.channels === '2',
        })),
      },
    })

    const { getCachedClientPlaybackCapabilities, getClientPlaybackCapabilities } = await import(
      './media-capabilities'
    )

    const syncCaps = getCachedClientPlaybackCapabilities()
    expect(syncCaps.video_codecs).toContain('h264')
    expect(syncCaps.audio_codecs).toEqual(expect.arrayContaining(['eac3', 'aac']))

    const asyncCaps = await getClientPlaybackCapabilities()
    expect(asyncCaps.audio_channel_codecs?.eac3).toBe(6)
    expect(asyncCaps.audio_channel_codecs?.aac).toBe(2)
    expect(asyncCaps.max_audio_channels).toBe(6)

    // Subsequent sync call returns cached resolved object
    expect(getCachedClientPlaybackCapabilities()).toBe(asyncCaps)
  })

  it('falls back to video.canPlayType and default h264/aac when MediaSource is absent', async () => {
    vi.stubGlobal('MediaSource', undefined)
    Object.defineProperty(navigator, 'mediaCapabilities', {
      configurable: true,
      value: undefined,
    })

    const { getClientPlaybackCapabilities } = await import('./media-capabilities')
    const caps = await getClientPlaybackCapabilities()
    expect(caps.video_codecs).toEqual(['h264'])
    expect(caps.audio_codecs).toEqual(['aac'])
    expect(caps.max_audio_channels).toBe(2)
  })
})
