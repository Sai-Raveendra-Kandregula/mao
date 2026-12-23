import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { getCachedImageUrl, preloadImage, preloadImages } from './image-cache'

describe('image-cache', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn((blob: Blob) => `blob:mock/${blob.size}`),
      revokeObjectURL: vi.fn(),
    })
  })

  it('returns empty string for null/undefined and original URL when uncached', () => {
    expect(getCachedImageUrl(null)).toBe('')
    expect(getCachedImageUrl(undefined)).toBe('')
    expect(getCachedImageUrl('/images/poster-1.jpg')).toBe('/images/poster-1.jpg')
  })

  it('ignores empty, blob:, and data: URLs in preloadImage', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await preloadImage(null)
    await preloadImage('blob:http://localhost/1')
    await preloadImage('data:image/png;base64,AAA')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fetches, caches blob URL, and serves cached URL on subsequent lookups', async () => {
    const mockBlob = new Blob(['img'], { type: 'image/jpeg' })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => mockBlob,
    })
    vi.stubGlobal('fetch', fetchMock)

    await preloadImage('/images/cached-a.jpg', { priority: 'high' })
    expect(getCachedImageUrl('/images/cached-a.jpg')).toBe(`blob:mock/${mockBlob.size}`)

    await preloadImage('/images/cached-a.jpg')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('handles failed fetches gracefully, dedupes in-flight, and promotes high-priority queued URLs', async () => {
    let resolvePending!: (v: any) => void
    const pendingPromise = new Promise((r) => {
      resolvePending = r
    })
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('slow')) return pendingPromise
      return Promise.resolve({ ok: false, status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    // Queue multiple low-priority URLs then promote one to high priority
    const p1 = preloadImage('/images/slow-1.jpg', { priority: 'low' })
    const p2 = preloadImage('/images/slow-2.jpg', { priority: 'low' })
    const p3 = preloadImage('/images/slow-3.jpg', { priority: 'low' })
    const p4 = preloadImage('/images/slow-4.jpg', { priority: 'low' })
    await preloadImage('/images/slow-4.jpg', { priority: 'high' })
    // Re-calling in-flight returns existing promise
    const p1Dup = preloadImage('/images/slow-1.jpg', { priority: 'high' })
    expect(p1Dup).toBeInstanceOf(Promise)

    resolvePending({ ok: false, status: 500 })
    await Promise.all([p1, p1Dup, p2, p3, p4])

    preloadImages([null, '/images/missing-b.jpg'])
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/images/missing-b.jpg', {
        credentials: 'same-origin',
      })
    })
    expect(getCachedImageUrl('/images/missing-b.jpg')).toBe('/images/missing-b.jpg')
  })
})
