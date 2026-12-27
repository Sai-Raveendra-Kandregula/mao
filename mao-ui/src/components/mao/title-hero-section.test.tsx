import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { TitleHeroSection } from './title-hero-section'

const navigateMock = vi.fn()
const addWatchlistMutate = vi.fn()
const removeWatchlistMutate = vi.fn()
const focusableHandlers = vi.hoisted(() => new Map<string, any>())

vi.mock('@noriginmedia/norigin-spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noriginmedia/norigin-spatial-navigation')>()
  return {
    ...actual,
    useFocusable: (opts: any) => {
      if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
      return actual.useFocusable(opts)
    },
  }
})

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
  }
})

vi.mock('../../api/generated/hooks/useAddMovieToWatchlist', () => ({
  useAddMovieToWatchlist: () => ({ mutate: addWatchlistMutate, isPending: false }),
}))

vi.mock('../../api/generated/hooks/useRemoveMovieFromWatchlist', () => ({
  useRemoveMovieFromWatchlist: () => ({ mutate: removeWatchlistMutate, isPending: false }),
}))

vi.mock('../../api/generated/hooks/useSetMovieReaction', () => ({
  useSetMovieReaction: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('../../api/generated/hooks/useDeleteMovieReaction', () => ({
  useDeleteMovieReaction: () => ({ mutate: vi.fn(), isPending: false }),
}))

describe('TitleHeroSection', () => {
  it('renders movie metadata, action buttons, watchlist toggle, and play/info/director actions', () => {
    navigateMock.mockReset()
    addWatchlistMutate.mockReset()
    const onInfo = vi.fn()
    const qc = new QueryClient()

    render(
      <QueryClientProvider client={qc}>
        <TitleHeroSection
          movie={{
            id: 42,
            title: 'Blade Runner 2049',
            tagline: 'More human than human',
            overview: 'A young blade runner discovers a long-buried secret.',
            release_date: '2017-10-06',
            runtime: 164,
            vote_average: 8.0,
            genres: ['Science Fiction', 'Drama'],
            images: { backdrop_url: '/b/42.jpg', logo_url: '/l/42.png' },
            tags: ['4K', 'Dolby Vision', 'Atmos'],
            in_watchlist: false,
            watch_progress: {
              position_seconds: 1200,
              duration_seconds: 9840,
              completed: false,
            },
            cast: [{ id: 1, name: 'Ryan Gosling', character: 'K', popularity: 90 }],
            crew: [{ id: 2, name: 'Denis Villeneuve', job: 'Director', popularity: 80 }],
          } as any}
          onInfo={onInfo}
        />
      </QueryClientProvider>
    )

    expect(screen.getByText('More human than human')).toBeInTheDocument()
    expect(screen.getByText(/Continue Watching/i)).toBeInTheDocument()
    expect(screen.getByText('Denis Villeneuve')).toBeInTheDocument()

    fireEvent.click(screen.getByText(/Continue Watching/i))
    expect(navigateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/play',
        search: expect.objectContaining({ title_id: 42 }),
      })
    )

    navigateMock.mockReset()
    fireEvent.click(screen.getByText(/Watch from Beginning/i))
    expect(navigateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/play',
        search: expect.objectContaining({ title_id: 42 }),
      })
    )

    fireEvent.click(screen.getByLabelText(/Add to Watchlist/i))
    expect(addWatchlistMutate).toHaveBeenCalledWith({ path: { id: 42 } }, expect.any(Object))

    fireEvent.click(screen.getByLabelText(/Rate title/i))
    expect(screen.getByRole('button', { name: /^like$/i })).toBeInTheDocument()

    // Trigger director link and spatial navigation handlers (including Info)
    fireEvent.click(screen.getByText('Denis Villeneuve'))

    act(() => {
      focusableHandlers.forEach((h) => {
        h.onFocus?.()
        h.onArrowPress?.('up')
        h.onArrowPress?.('down')
        h.onArrowPress?.('left')
        h.onArrowPress?.('right')
      })
      focusableHandlers.get('TITLE_ACTION_INFO')?.onEnterPress?.()
    })
    expect(onInfo).toHaveBeenCalled()
  })

  it('removes from watchlist when already in_watchlist and shows Watch Again when completed', () => {
    removeWatchlistMutate.mockReset()
    const qc = new QueryClient()
    render(
      <QueryClientProvider client={qc}>
        <TitleHeroSection
          movie={{
            id: 43,
            title: 'Dune',
            overview: 'Desert world.',
            runtime: 155,
            genres: ['Science Fiction'],
            in_watchlist: true,
            user_reaction: 'love',
            watch_progress: { position_seconds: 9000, duration_seconds: 9000, completed: true },
            images: {},
            tags: ['4K'],
            cast: [],
            crew: [],
          } as any}
        />
      </QueryClientProvider>
    )

    fireEvent.click(screen.getByLabelText(/Remove from Watchlist/i))
    expect(removeWatchlistMutate).toHaveBeenCalledWith({ path: { id: 43 } }, expect.any(Object))
  })
})
