import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { SubtitleOverlay } from './subtitle-overlay'

vi.mock('../../context/auth', () => ({
  useAuth: () => ({
    activeProfile: {
      subtitle_preferences: {
        style: 'yellow_on_black',
        bg_transparency: 25,
      },
    },
  }),
}))

describe('SubtitleOverlay', () => {
  it('fetches WebVTT cues and renders active cue at video currentTime', async () => {
    const vtt = `WEBVTT\n\n00:00:01.000 --> 00:00:10.000\nHello <i>World</i>`
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        body: null,
        text: async () => vtt,
      })
    )

    const videoEl = document.createElement('video')
    Object.defineProperty(videoEl, 'readyState', { value: 1, configurable: true })
    Object.defineProperty(videoEl, 'currentTime', { value: 3, configurable: true })
    Object.defineProperty(videoEl, 'paused', { value: false, configurable: true })

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    const { container } = render(
      <QueryClientProvider client={qc}>
        <SubtitleOverlay
          videoRef={{ current: videoEl }}
          mediaFileId={12}
          subtitleTrackId={3}
          actualStreamStartTime={0}
          isDirectStream={true}
          controlsVisible={true}
        />
      </QueryClientProvider>
    )

    await waitFor(() => {
      videoEl.dispatchEvent(new Event('timeupdate'))
      expect(container.textContent).toContain('Hello')
      expect(container.textContent).toContain('World')
    })

    // Test PiP enter/leave events
    Object.defineProperty(document, 'pictureInPictureElement', { value: videoEl, configurable: true })
    videoEl.dispatchEvent(new Event('enterpictureinpicture'))
    Object.defineProperty(document, 'pictureInPictureElement', { value: null, configurable: true })
    videoEl.dispatchEvent(new Event('leavepictureinpicture'))
  })

  it('parses streamed WebVTT chunks via ReadableStream reader', async () => {
    const encoder = new TextEncoder()
    const chunks = [
      encoder.encode('WEBVTT\n\n00:00:01.000 --> 00:00:10.000\nStreamed Cue\n\n'),
    ]
    let idx = 0
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        body: {
          getReader: () => ({
            read: async () =>
              idx < chunks.length
                ? { done: false, value: chunks[idx++] }
                : { done: true, value: undefined },
          }),
        },
      })
    )

    const videoEl = document.createElement('video')
    Object.defineProperty(videoEl, 'readyState', { value: 1, configurable: true })
    Object.defineProperty(videoEl, 'currentTime', { value: 2, configurable: true })

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={qc}>
        <SubtitleOverlay
          videoRef={{ current: videoEl }}
          mediaFileId={99}
          subtitleTrackId={5}
          actualStreamStartTime={0}
          isDirectStream={true}
        />
      </QueryClientProvider>
    )

    await waitFor(() => {
      videoEl.dispatchEvent(new Event('timeupdate'))
      expect(container.textContent).toContain('Streamed Cue')
    })
  })
})
