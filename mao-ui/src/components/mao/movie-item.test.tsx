import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import {
  clearMovieItemClick,
  markMovieItemClick,
  MovieItem,
  shouldAnimateFromMovieItem,
} from './movie-item'

const navigateMock = vi.fn()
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
    createLink: (Comp: any) => ({ to: _to, search: _s, preload: _p, ...rest }: any) => (
      <Comp href="#" {...rest} />
    ),
    Link: ({ children, onClick, onMouseEnter, ...rest }: any) => (
      <a href="#" onClick={onClick} onMouseEnter={onMouseEnter} {...rest}>
        {children}
      </a>
    ),
  }
})

vi.mock('../../api/generated/hooks/useGetMovieById', () => ({
  getMovieByIdQueryOptions: ({ path }: { path: { id: number } }) => ({
    queryKey: ['movie', path.id],
    queryFn: async () => ({ id: path.id }),
  }),
}))

describe('MovieItem', () => {
  it('tracks recent click animation window via mark/shouldAnimate/clear helpers', () => {
    clearMovieItemClick()
    expect(shouldAnimateFromMovieItem(1, 'home')).toBe(false)

    markMovieItemClick(1, 'home')
    expect(shouldAnimateFromMovieItem(1, 'home')).toBe(true)
    expect(shouldAnimateFromMovieItem(2, 'home')).toBe(false)

    clearMovieItemClick()
    expect(shouldAnimateFromMovieItem(1, 'home')).toBe(false)
  })

  it('renders poster, rating badge, progress bar, and navigates to title or /play', () => {
    navigateMock.mockReset()
    const qc = new QueryClient()
    ;(qc as any).query = vi.fn()

    const onHoverMovie = vi.fn()
    const movie = {
      id: 77,
      title: 'Inception',
      vote_average: 8.8,
      images: { poster_url: '/p/77.jpg', backdrop_url: '/b/77.jpg' },
      watch_progress: {
        media_file_id: 9,
        audio_track_id: 2,
        subtitle_track_id: 4,
        position_seconds: 600,
        duration_seconds: 1200,
      },
    } as any

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <MovieItem
          movie={movie}
          from="recently_added"
          showRating={true}
          showProgress={true}
          onHoverMovie={onHoverMovie}
        />
      </QueryClientProvider>
    )

    expect(screen.getByAltText('Inception')).toHaveAttribute('src', '/p/77.jpg')
    expect(screen.getByText('8.8')).toBeInTheDocument()

    fireEvent.mouseEnter(screen.getByAltText('Inception').closest('a')!)
    expect(onHoverMovie).toHaveBeenCalledWith(movie)

    fireEvent.click(screen.getByAltText('Inception').closest('a')!)
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/title-{$id}',
      params: { id: '77' },
      search: expect.any(Function),
    })
    const searchFn = navigateMock.mock.calls[0][0].search
    expect(searchFn({})).toEqual({ fromTrigger: 'recently_added' })
    expect(searchFn({})).not.toHaveProperty('title_id')

    // playOnEnter routes directly to /play when watch_progress exists (after 400ms nav debounce)
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000)
    rerender(
      <QueryClientProvider client={qc}>
        <MovieItem
          movie={{ ...movie, id: 78 }}
          from="continue_watching"
          playOnEnter={true}
          showProgress={true}
        />
      </QueryClientProvider>
    )
    fireEvent.click(screen.getByAltText('Inception').closest('a')!)
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/play',
      search: {
        title_id: 78,
        mediaId: 9,
        audio: 2,
        sub: 4,
      },
    })

    // No-poster fallback renders title text
    rerender(
      <QueryClientProvider client={qc}>
        <MovieItem
          movie={{ id: 79, title: 'No Poster Film', images: {} } as any}
          from="fallback"
        />
      </QueryClientProvider>
    )
    expect(screen.getByText('No Poster Film')).toBeInTheDocument()

    // Trigger spatial focus & enter on MOVIE_FALLBACK_79
    vi.useFakeTimers()
    act(() => {
      focusableHandlers.get('MOVIE_FALLBACK_79')?.onFocus?.()
      vi.advanceTimersByTime(400)
      focusableHandlers.get('MOVIE_FALLBACK_79')?.onEnterPress?.()
    })
    vi.useRealTimers()
    nowSpy.mockRestore()
  })
})
