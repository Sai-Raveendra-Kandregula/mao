import { describe, expect, it, vi } from 'vite-plus/test'
import { getTitleCredits } from './credits'
import { getTitleDetails } from './details'
import { getTitleImages } from './images'

describe('tmdb store helpers', () => {
  it('fetches credits, details with country certification, and images with optional language', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ json: async () => ({ id: 1, cast: [] }) })
      .mockResolvedValueOnce({
        json: async () => ({
          id: 1,
          release_date: '2020-01-01',
          release_dates: {
            results: [
              {
                iso_3166_1: 'IN',
                release_dates: [{ type: 3, certification: 'UA', release_date: '2020-02-01' }],
              },
            ],
          },
        }),
      })
      .mockResolvedValueOnce({
        json: async () => ({ id: 1, release_date: '2020-01-01', release_dates: { results: [] } }),
      })
      .mockResolvedValueOnce({ json: async () => ({ id: 1, backdrops: [], logos: [], posters: [] }) })
      .mockResolvedValueOnce({ json: async () => ({ id: 1, backdrops: [], logos: [], posters: [] }) })

    vi.stubGlobal('fetch', fetchMock)

    const credits = await getTitleCredits('1')
    expect(credits.id).toBe(1)

    const detailsIN = await getTitleDetails('1', 'IN')
    expect(detailsIN.certification).toBe('UA')
    expect(detailsIN.release_date).toBe('2020-02-01')

    const detailsNR = await getTitleDetails('1', 'US')
    expect(detailsNR.certification).toBe('NR')

    await getTitleImages('1')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.themoviedb.org/3/movie/1/images',
      expect.any(Object)
    )

    await getTitleImages('1', 'en')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.themoviedb.org/3/movie/1/images?language=en',
      expect.any(Object)
    )
  })
})
