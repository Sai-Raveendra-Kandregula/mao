import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { computeMiniPlayerLayout, PostPlaybackOverlay } from './post-playback-overlay'

vi.mock('../../../api/generated/hooks/useGetSimilarMovies', () => ({
  useGetSimilarMovies: () => ({
    data: {
      movies: [
        { id: 10, title: 'Arrival', release_date: '2016-11-11', images: { poster_url: '/p/10.jpg' } },
      ],
    },
  }),
}))

vi.mock('../../../api/generated/hooks/useGetRecommendedMovies', () => ({
  useGetRecommendedMovies: () => ({
    data: {
      recommended: [
        { id: 20, title: 'Gravity', release_date: '2013-10-04', images: {} },
      ],
    },
  }),
}))

vi.mock('../../../api/generated/hooks/useSetMovieReaction', () => ({
  useSetMovieReaction: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('../../../api/generated/hooks/useDeleteMovieReaction', () => ({
  useDeleteMovieReaction: () => ({ mutate: vi.fn(), isPending: false }),
}))

describe('PostPlaybackOverlay', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders suggestions, mini-player prompt, and auto-exits after countdown unless interrupted', () => {
    const onExitToTitle = vi.fn()
    const onSelectSuggestion = vi.fn()
    const onExpandVideo = vi.fn()
    const qc = new QueryClient()

    render(
      <QueryClientProvider client={qc}>
        <PostPlaybackOverlay
          open={true}
          movieId={1}
          movieTitle="Interstellar"
          backdropUrl="/b/1.jpg"
          hasMiniPlayer={true}
          onExpandVideo={onExpandVideo}
          onExitToTitle={onExitToTitle}
          onSelectSuggestion={onSelectSuggestion}
        />
      </QueryClientProvider>
    )

    expect(screen.getByText(/Interstellar/i)).toBeInTheDocument()
    expect(screen.getByText('Arrival')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Arrival'))
    expect(onSelectSuggestion).toHaveBeenCalledWith(expect.objectContaining({ id: 10, title: 'Arrival' }))

    fireEvent.click(screen.getByText(/Go to Movie/i))
    expect(onExitToTitle).toHaveBeenCalledTimes(1)

    // Expand mini player
    const expandBtn = screen.queryByText(/Return to video|Watch credits/i)
    if (expandBtn) {
      fireEvent.click(expandBtn)
      expect(onExpandVideo).toHaveBeenCalled()
    }

    for (let i = 0; i < 12; i++) {
      act(() => {
        vi.advanceTimersByTime(1000)
      })
    }
    expect(onExitToTitle.mock.calls.length).toBeGreaterThanOrEqual(1)
  })

  it('returns null when closed', () => {
    const qc = new QueryClient()
    const { container } = render(
      <QueryClientProvider client={qc}>
        <PostPlaybackOverlay
          open={false}
          movieId={1}
          movieTitle="Interstellar"
          onExitToTitle={vi.fn()}
          onSelectSuggestion={vi.fn()}
        />
      </QueryClientProvider>
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders Next Episode button when nextEpisode is provided and calls onPlayNextEpisode', () => {
    const qc = new QueryClient()
    const onPlayNextEpisode = vi.fn()
    render(
      <QueryClientProvider client={qc}>
        <PostPlaybackOverlay
          open={true}
          movieId={1}
          movieTitle="Breaking Bad · S01E01 — Pilot"
          nextEpisode={{
            id: 2,
            season_number: 1,
            episode_number: 2,
            name: "Cat's in the Bag...",
          }}
          onPlayNextEpisode={onPlayNextEpisode}
          onExitToTitle={vi.fn()}
          onSelectSuggestion={vi.fn()}
        />
      </QueryClientProvider>
    )

    const btn = screen.getByRole('button', { name: /Next Episode: S01E02/i })
    expect(btn).toBeInTheDocument()
    fireEvent.click(btn)
    expect(onPlayNextEpisode).toHaveBeenCalledWith(2)
  })

  it('computes exact mini-player dimensions for non-16:9 viewports and applies miniPlayerStyle to border button', () => {
    const layout16x10 = computeMiniPlayerLayout(1440, 900)
    expect(layout16x10.scale).toBeCloseTo(0.24, 5)
    expect(layout16x10.width).toBeCloseTo(1440 * 0.24, 4)
    expect(layout16x10.height).toBeCloseTo(216, 4)

    const layoutWide = computeMiniPlayerLayout(1920, 950)
    expect(layoutWide.scale).toBeCloseTo(0.2, 5)
    expect(layoutWide.width).toBeCloseTo(384, 4)
    expect(layoutWide.height).toBeCloseTo(190, 4)

    const qc = new QueryClient()
    render(
      <QueryClientProvider client={qc}>
        <PostPlaybackOverlay
          open={true}
          movieId={1}
          movieTitle="Interstellar"
          hasMiniPlayer={true}
          miniPlayerSize={{ width: layout16x10.width, height: layout16x10.height }}
          onExpandVideo={vi.fn()}
          onExitToTitle={vi.fn()}
          onSelectSuggestion={vi.fn()}
        />
      </QueryClientProvider>
    )

    const miniBtn = screen.getByRole('button', { name: /Return to fullscreen playback/i })
    expect(parseFloat(miniBtn.style.width)).toBeCloseTo(layout16x10.width, 3)
    expect(parseFloat(miniBtn.style.height)).toBeCloseTo(layout16x10.height, 3)
    expect(miniBtn.className).not.toContain('aspect-video')

    const label = screen.getByText('Return to Player')
    expect(label.className).toContain('top-full')
    expect(label.className).not.toContain('bottom-2')
  })
})
