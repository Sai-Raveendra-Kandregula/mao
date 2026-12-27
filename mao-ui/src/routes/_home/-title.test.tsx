import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { clearRouteFocus, getRouteFocusState, saveRouteFocus } from '#lib/focus-memory'
import { TitlePreview } from './-title'

const focusableHandlers = vi.hoisted(() => new Map<string, any>())
const setFocusMock = vi.hoisted(() => vi.fn())
const doesFocusableExistMock = vi.hoisted(() => vi.fn(() => true))
const getCurrentFocusKeyMock = vi.hoisted(() => vi.fn<() => string | null>(() => null))
const heroPropsMock = vi.hoisted(() => vi.fn())

vi.mock('#lib/spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/spatial-navigation')>()
  return {
    ...actual,
    setFocus: (...args: any[]) => setFocusMock(...args),
    doesFocusableExist: (...args: any[]) => doesFocusableExistMock(...args),
    getCurrentFocusKey: () => getCurrentFocusKeyMock(),
    SpatialNavigation: {
      ...actual.SpatialNavigation,
      updateAllLayouts: vi.fn(),
    },
    useFocusable: (opts: any) => {
      if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
      return actual.useFocusable(opts)
    },
  }
})

let mockSearch: Record<string, any> = {}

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
  TitleHeroSection: (props: any) => {
    heroPropsMock(props)
    const { movie, onPlay, onRestart, onInfo, focusPlayOnMount } = props
    return (
      <div data-testid="hero" data-focus-play-on-mount={String(Boolean(focusPlayOnMount))}>
        <span>{movie.title}</span>
        <button type="button" onClick={onPlay}>HeroPlay</button>
        <button type="button" onClick={onRestart}>HeroRestart</button>
        <button type="button" onClick={onInfo}>HeroInfo</button>
      </div>
    )
  },
}))
vi.mock('#components/mao/chapters-section', () => ({
  ChaptersSection: () => <div data-testid="chapters" />,
}))
vi.mock('#components/mao/collections-section', () => ({
  CollectionMoviesRow: () => <div data-testid="collection-row" />,
}))
vi.mock('#components/mao/cast-carousel', () => ({
  CastCarousel: () => (
    <div id="TITLE_CAST_SECTION" data-carousel-role="window" data-carousel-offset="0" data-testid="cast">
      <button type="button" data-focus-key="CAST_MEMBER_1">Zendaya</button>
    </div>
  ),
  CrewCarousel: () => <div data-testid="crew" />,
}))
vi.mock('#components/mao/title-recommendation-rows', () => ({
  MoreLikeThisRow: () => <div data-testid="more-like-this" />,
  YouMayAlsoLikeRow: () => <div data-testid="you-may-also-like" />,
}))

describe('TitlePreview', () => {
  beforeEach(() => {
    setFocusMock.mockClear()
    doesFocusableExistMock.mockReturnValue(true)
    getCurrentFocusKeyMock.mockReturnValue(null)
    heroPropsMock.mockClear()
    clearRouteFocus('/title-42')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns null when id is 0 and renders full title sections when set', () => {
    const qc = new QueryClient()
    mockSearch = {}
    const { container, rerender } = render(
      <QueryClientProvider client={qc}>
        <TitlePreview id={0} />
      </QueryClientProvider>
    )
    expect(container.firstChild).toBeNull()

    mockSearch = { fromTrigger: 'home_collection' }
    rerender(
      <QueryClientProvider client={qc}>
        <TitlePreview id={42} />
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

  it('restores saved focus, scrollTop, and carousel offset across StrictMode remount and fades in after restore', () => {
    vi.useFakeTimers()
    const qc = new QueryClient()
    mockSearch = { fromTrigger: 'home_collection' }
    saveRouteFocus('/title-42', 'CAST_MEMBER_1', 640, { TITLE_CAST_SECTION: 480 })
    getCurrentFocusKeyMock.mockReturnValue('STALE_PREVIOUS_KEY')

    // Simulate StrictMode mount -> cleanup -> remount before restore timer fires
    const first = render(
      <QueryClientProvider client={qc}>
        <TitlePreview id={42} />
      </QueryClientProvider>
    )
    first.unmount()

    expect(getRouteFocusState('/title-42')).toEqual({
      focusKey: 'CAST_MEMBER_1',
      scrollTop: 640,
      carouselOffsets: { TITLE_CAST_SECTION: 480 },
    })

    const { container } = render(
      <QueryClientProvider client={qc}>
        <TitlePreview id={42} />
      </QueryClientProvider>
    )

    const scrollArea = container.querySelector('#title-preview-scroll') as HTMLElement
    const viewport = scrollArea.querySelector('[data-slot="scroll-area-viewport"]') as HTMLElement
    const scrollToSpy = vi.fn()
    viewport.scrollTo = scrollToSpy

    const castCarousel = screen.getByTestId('cast')
    const restoredOffsets: number[] = []
    castCarousel.addEventListener('mao:carousel-restore', (e) => {
      restoredOffsets.push((e as CustomEvent<{ offset: number }>).detail.offset)
    })

    // Before restore timer completes: opacity-0 and Hero does not steal focus
    expect(scrollArea.className).toContain('opacity-0')
    expect(screen.getByTestId('hero')).toHaveAttribute('data-focus-play-on-mount', 'false')

    act(() => {
      vi.advanceTimersByTime(60)
    })

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 640, behavior: 'instant' })
    expect(restoredOffsets).toEqual([480])
    expect(setFocusMock).toHaveBeenCalledWith('CAST_MEMBER_1')
    expect(scrollArea.className).toContain('opacity-100')
  })
})
