import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { customFetch } from './api-client'

describe('customFetch', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('builds query params, attaches Authorization header, and returns parsed JSON', async () => {
    localStorage.setItem('mao_token', 'jwt-123')
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await customFetch<{ ok: boolean }>({
      url: '/api/movies',
      method: 'get',
      params: { page: 2, empty: undefined, nil: null, sort: 'title' },
    })

    expect(result).toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/movies?page=2&sort=title',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer jwt-123',
        }),
      })
    )
  })

  it('appends query params with & when URL already has a query string and sends JSON body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 9 }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await customFetch({
      url: '/api/movies?existing=1',
      method: 'post',
      params: { q: 'dune' },
      data: { reaction: 'love' },
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/movies?existing=1&q=dune',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ reaction: 'love' }),
      })
    )
  })

  it('dispatches mao:unauthorized on 401 outside login/verify-pin and throws enriched error', async () => {
    const listener = vi.fn()
    window.addEventListener('mao:unauthorized', listener)

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ error: 'Session expired' }),
      })
    )

    await expect(customFetch({ url: '/api/home', method: 'GET' })).rejects.toMatchObject({
      message: 'Session expired',
      status: 401,
      data: { error: 'Session expired' },
    })
    expect(listener).toHaveBeenCalledTimes(1)

    window.removeEventListener('mao:unauthorized', listener)
  })

  it('falls back to statusText when error JSON parsing fails and skips unauthorized event for login', async () => {
    const listener = vi.fn()
    window.addEventListener('mao:unauthorized', listener)

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => {
          throw new Error('not json')
        },
      })
    )

    await expect(customFetch({ url: '/api/auth/login', method: 'POST' })).rejects.toMatchObject({
      message: 'Unauthorized',
      status: 401,
    })
    expect(listener).not.toHaveBeenCalled()

    window.removeEventListener('mao:unauthorized', listener)
  })
})
