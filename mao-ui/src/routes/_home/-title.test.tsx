import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { TitlePreview } from './-title'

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

let mockSearch: Record<string, any> = { title_id: 0 }

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useSearch: () => mockSearch,
  }
})

vi.mock('../../api/generated/hooks/useGetMovieById', () => ({
  useGetMovieById: ({ path }: any) => ({
    data: path.id
      ? {
          id: path.id,
          title: 'Dune',
          overview: 'Desert world.',
          images: {},
          tags: ['4K'],
          cast: [{ id: 1, name: 'Zendaya', character: 'Chani', popularity: 90 }],
          crew: [{ id: 2, name: 'Denis Villeneuve', job: 'Director', popularity: 80 }],
          media_files: [
            { id: 10, chapters: [{ index: 1, title: 'Opening', start_seconds: 0, end_seconds: 60 }] },
          ],
          collections: [{ id: 5, name: 'Dune Collection' }],
        }
      : undefined,
  }),
  getMovieByIdQueryOptions: ({ path }: any) => ({
    queryKey: ['movie', path.id],
    queryFn: async () => ({ id: path.id }),
  }),
}))

vi.mock('#components/mao/title-hero-section', () => ({
  TitleHeroSection: ({ movie, onPlay, onRestart, onInfo }: any) => (
    <div data-testid="hero">
      <span>{movie.title}</span>
      <button type="button" onClick={onPlay}>HeroPlay</button>
      <button type="button" onClick={onRestart}>HeroRestart</button>
      <button type="button" onClick={onInfo}>HeroInfo</button>
    </div>
  ),
}))
vi.mock('#components/mao/chapters-section', () => ({
  ChaptersSection: () => <div data-testid="chapters" />,
}))
vi.mock('#components/mao/collections-section', () => ({
  CollectionMoviesRow: () => <div data-testid="collection-row" />,
}))
vi.mock('#components/mao/cast-carousel', () => ({
  CastCarousel: () => <div data-testid="cast" />,
  CrewCarousel: () => <div data-testid="crew" />,
}))
vi.mock('#components/mao/title-recommendation-rows', () => ({
  MoreLikeThisRow: () => <div data-testid="more-like-this" />,
  YouMayAlsoLikeRow: () => <div data-testid="you-may-also-like" />,
}))

describe('TitlePreview', () => {
  it('returns null when title_id is 0 and renders full title sections when set', () => {
    const qc = new QueryClient()
    mockSearch = { title_id: 0 }
    const { container, rerender } = render(
      <QueryClientProvider client={qc}>
        <TitlePreview />
      </QueryClientProvider>
    )
    expect(container.firstChild).toBeNull()

    mockSearch = { title_id: 42, fromTrigger: 'home_collection' }
    rerender(
      <QueryClientProvider client={qc}>
        <TitlePreview />
      </QueryClientProvider>
    )

    expect(screen.getByTestId('hero')).toHaveTextContent('Dune')
    expect(screen.getByTestId('chapters')).toBeInTheDocument()
    expect(screen.getByTestId('collection-row')).toBeInTheDocument()
    expect(screen.getByTestId('cast')).toBeInTheDocument()
    expect(screen.getByTestId('crew')).toBeInTheDocument()
    expect(screen.getByTestId('more-like-this')).toBeInTheDocument()
    expect(screen.getByTestId('you-may-also-like')).toBeInTheDocument()

    screen.getByText('HeroPlay').click()
    screen.getByText('HeroRestart').click()
    screen.getByText('HeroInfo').click()

    // Close button on OverlayContainer & spatial nextFocusResolver / onBackArrowPress
    act(() => {
      const tp = focusableHandlers.get('TITLE_PREVIEW')
      const siblings = [
        { focusKey: 'TITLE_HERO', focusable: true },
        { focusKey: 'TITLE_CHAPTERS', focusable: true },
        { focusKey: 'TITLE_CAST', focusable: true },
      ]
      tp?.nextFocusResolver?.('down', 'TITLE_HERO', siblings)
      tp?.nextFocusResolver?.('up', 'TITLE_CAST', siblings)
      tp?.nextFocusResolver?.('left', 'TITLE_HERO', siblings)
      focusableHandlers.get('TITLE_NAV_BACK')?.onArrowPress?.('down')
      focusableHandlers.get('TITLE_NAV_BACK')?.onArrowPress?.('up')
    })

    const buttons = screen.getAllByRole('button')
    buttons[0].click()
  })
})
