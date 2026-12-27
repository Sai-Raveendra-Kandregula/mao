import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

let mockHomeData: any = {
  featured: [{ id: 1, title: 'Dune', overview: 'Desert planet', images: {} }],
  sections: {
    'Continue Watching': { order: 0, item_type: 'title', has_more: false, items: [{ id: 2, title: 'Tenet', images: {} }] },
    'Top Rated': { order: 1, item_type: 'title', has_more: true, sort_key: 'rating', items: [{ id: 3, title: 'Arrival', images: {} }] },
    Collections: { order: 2, item_type: 'collection', has_more: false, items: [{ id: 4, name: 'Sci-Fi Saga', movie_count: 2 }] },
    Genres: { order: 3, item_type: 'genre', has_more: false, items: ['Action'] },
  },
}

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: () => (opts: any) => {
      const r: any = { ...opts, options: opts, update: () => r }
      return r
    },
    useSearch: () => ({}),
    useChildMatches: () => [],
  }
})

vi.mock('../../context/header', () => ({
  useHeaderContext: () => ({ setType: vi.fn() }),
}))

let mockHomeError: any = null
let mockIsHomeError = false

vi.mock('../../api/generated/hooks/useGetHome', () => ({
  useGetHome: () => ({
    data: mockHomeData,
    isLoading: false,
    isError: mockIsHomeError,
    error: mockHomeError,
  }),
}))

vi.mock('../-home/spotlight', () => ({
  HeroSpotlight: ({ movies }: any) => <div data-testid="hero-spotlight">{movies[0]?.title}</div>,
}))
vi.mock('#components/mao/continue-watching-section', () => ({
  ContinueWatchingSection: () => <div data-testid="continue-watching" />,
}))
vi.mock('#components/mao/movie-section', () => ({
  MovieSection: ({ title }: any) => <div data-testid="movie-section">{title}</div>,
}))
vi.mock('#components/mao/collections-section', () => ({
  CollectionsSection: () => <div data-testid="collections-section" />,
}))
vi.mock('#components/mao/genres-section', () => ({
  GenresSection: () => <div data-testid="genres-section" />,
}))

vi.mock('#lib/spatial-navigation', () => ({
  useFocusable: () => ({ ref: { current: null }, focused: false, focusKey: 'MOCK' }),
  FocusContext: { Provider: ({ children }: any) => children },
  setFocus: vi.fn(),
  doesFocusableExist: () => true,
  getCurrentFocusKey: () => null,
}))

import { HomePage } from './-home-page'

describe('HomePage', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders spotlight and curated sections after mount timer, and empty state when library is empty', () => {
    expect(HomePage).toBeTypeOf('function')
    const qc = new QueryClient()

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <HomePage />
      </QueryClientProvider>
    )

    act(() => {
      vi.advanceTimersByTime(150)
    })
    act(() => {
      vi.advanceTimersByTime(150)
    })
    act(() => {
      vi.advanceTimersByTime(150)
    })

    expect(screen.getByTestId('hero-spotlight')).toHaveTextContent('Dune')
    expect(screen.getByTestId('continue-watching')).toBeInTheDocument()
    expect(screen.getByTestId('movie-section')).toHaveTextContent('Top Rated')
    expect(screen.getByTestId('collections-section')).toBeInTheDocument()
    expect(screen.getByTestId('genres-section')).toBeInTheDocument()

    mockHomeData = { featured: [], sections: {} }
    mockIsHomeError = true
    mockHomeError = new Error('Backend offline')
    rerender(
      <QueryClientProvider client={qc}>
        <HomePage />
      </QueryClientProvider>
    )
    expect(screen.getByText('Your Library is Empty')).toBeInTheDocument()
    expect(screen.getByText(/Backend offline/i)).toBeInTheDocument()
    mockIsHomeError = false
    mockHomeError = null
  })
})
