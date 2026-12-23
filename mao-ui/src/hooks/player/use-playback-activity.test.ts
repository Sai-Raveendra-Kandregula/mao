import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { usePlaybackActivity } from './use-playback-activity'

describe('usePlaybackActivity', () => {
  it('posts playback telemetry with auth header and keepalive flag', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() =>
      usePlaybackActivity({ titleId: 42, mediaFileId: 7, token: 'tok-abc' })
    )

    expect(result.current.hasLoggedStartRef.current).toBe(false)
    expect(result.current.hasLoggedStopRef.current).toBe(false)

    result.current.sendPlaybackActivity('started_playing', 'Direct play', true)

    expect(fetchMock).toHaveBeenCalledWith('/api/activity/events', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok-abc',
      },
      body: JSON.stringify({
        event_type: 'started_playing',
        movie_id: 42,
        media_file_id: 7,
        details: 'Direct play',
      }),
      keepalive: true,
    })
  })

  it('omits Authorization header when token is null and ignores fetch rejections', () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('network'))
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() =>
      usePlaybackActivity({ titleId: 10, mediaFileId: undefined, token: null })
    )

    expect(() => result.current.sendPlaybackActivity('playback_error')).not.toThrow()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/activity/events',
      expect.objectContaining({
        headers: { 'Content-Type': 'application/json' },
        keepalive: false,
      })
    )
  })
})
