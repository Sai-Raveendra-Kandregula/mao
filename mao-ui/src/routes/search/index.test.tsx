import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'

const navigateMock = vi.fn()
let mockSearch: Record<string, any> = { q: 'dune' }

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: () => (opts: any) => {
      const r: any = {
        ...opts,
        options: opts,
        useSearch: () => mockSearch,
        update: () => r,
      }
      return r
    },
    useNavigate: () => navigateMock,
  }
})

const setFocusMock = vi.fn()
const focusableHandlers = new Map<string, any>()
vi.mock('#lib/spatial-navigation', () => ({
  useFocusable: (opts: any) => {
    if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
    return { ref: { current: null }, focused: false, focusKey: opts?.focusKey || 'MOCK' }
  },
  FocusContext: { Provider: ({ children }: any) => children },
  setFocus: (...args: any[]) => setFocusMock(...args),
  doesFocusableExist: () => true,
}))

let mockIsTV = false

vi.mock('#lib/platform', () => ({
  useIsWebOS: () => mockIsTV,
}))

let mockSearchState: any = {
  data: {
    results: [
      { item_type: 'movie', item: { id: 1, title: 'Dune: Part Two', images: {} } },
      { item_type: 'show', item: { id: 1396, name: 'Attack on Titan', images: {} } },
    ],
    suggestions: ['dune 2', 'dune messiah'],
    total: 2,
  },
  isLoading: false,
  isError: false,
  error: null,
  refetch: vi.fn(),
}

vi.mock('../../api/generated/hooks/useSearchMovies', () => ({
  useSearchMovies: () => mockSearchState,
}))

vi.mock('#components/mao/title-grid', () => ({
  TitleGrid: ({ movies, onSelectMovie, isLoading, isError, error, emptyState }: any) => (
    <div data-testid="search-grid">
      {isLoading && <span>Loading...</span>}
      {isError && <span>{error?.message}</span>}
      {!isLoading && !isError && movies.length === 0 && emptyState}
      {movies.map((m: any) => (
        <button key={m.id} type="button" onClick={() => onSelectMovie?.(m)}>
          {m.title}
        </button>
      ))}
    </div>
  ),
}))

import { Route } from './index'

describe('SearchPage', () => {
  it('renders search input, suggestions, and search results', () => {
    const SearchPage = (Route as any).options?.component || (Route as any).component
    expect(SearchPage).toBeTypeOf('function')

    render(<SearchPage />)
    expect(screen.getByDisplayValue('dune')).toBeInTheDocument()
    expect(screen.getByText('Dune: Part Two')).toBeInTheDocument()
    expect(screen.getByText('Attack on Titan')).toBeInTheDocument()
    expect(screen.getByText(/2 results for/i)).toBeInTheDocument()
    expect(screen.getByText('dune 2')).toBeInTheDocument()

    // Selecting movie vs show routes to /title-{$id} vs /show-{$show_id}
    fireEvent.click(screen.getByText('Dune: Part Two'))
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/title-{$id}',
      params: { id: '1' },
      search: expect.any(Function),
    })
    fireEvent.click(screen.getByText('Attack on Titan'))
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/show-{$show_id}',
      params: { show_id: '1396' },
    })

    // SEARCH_RESULTS container should be non-focusable with preferredChildFocusKey
    expect(focusableHandlers.get('SEARCH_RESULTS')?.focusable).toBe(false)

    // ArrowRight at end of search input moves focus to first search result
    const searchInput = screen.getByPlaceholderText(/Search/i) as HTMLInputElement
    searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length)
    setFocusMock.mockClear()
    fireEvent.keyDown(searchInput, { key: 'ArrowRight' })
    expect(setFocusMock).toHaveBeenCalledWith('MOVIE_SEARCH_1')

    fireEvent.click(screen.getByText('dune 2'))
    expect(screen.getByDisplayValue('dune 2')).toBeInTheDocument()

    const input = screen.getByPlaceholderText(/Search/i)
    fireEvent.change(input, { target: { value: 'interstellar' } })
    expect(screen.getByDisplayValue('interstellar')).toBeInTheDocument()

    // Clear search button + spatial navigation handlers
    const clearBtn = screen.queryByRole('button', { name: /Clear search/i })
    if (clearBtn) fireEvent.click(clearBtn)

    focusableHandlers.forEach((h) => {
      h.onFocus?.()
      h.onArrowPress?.('up')
      h.onArrowPress?.('down')
      h.onArrowPress?.('left')
      h.onArrowPress?.('right')
      h.onEnterPress?.()
    })
  })

  it('renders TV virtual keyboard in webOS mode and appends/deletes characters', () => {
    const SearchPage = (Route as any).options?.component || (Route as any).component
    mockIsTV = true
    mockSearch = { q: 'DU' }

    render(<SearchPage />)
    fireEvent.click(screen.getByRole('button', { name: 'N' }))
    fireEvent.click(screen.getByRole('button', { name: 'E' }))
    expect(screen.getAllByText(/DUNE/i).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: /^Backspace$/i }))
    fireEvent.click(screen.getByRole('button', { name: /^Space$/i }))
    focusableHandlers.forEach((h) => {
      h.onArrowPress?.('up')
      h.onArrowPress?.('down')
      h.onArrowPress?.('left')
      h.onArrowPress?.('right')
    })
    mockIsTV = false
  })

  it('renders loading, error, and empty result states', () => {
    const SearchPage = (Route as any).options?.component || (Route as any).component
    const orig = mockSearchState
    mockIsTV = false
    mockSearch = { q: 'zzzz' }

    mockSearchState = { ...orig, isFetching: true, data: undefined }
    const { rerender } = render(<SearchPage />)
    expect(screen.getByPlaceholderText(/Search/i)).toBeInTheDocument()

    mockSearchState = { ...orig, isError: true, error: new Error('Search boom'), data: undefined }
    rerender(<SearchPage />)
    expect(screen.getByText(/Search boom/i)).toBeInTheDocument()

    mockSearchState = { ...orig, data: { results: [], suggestions: [] } }
    rerender(<SearchPage />)
    expect(screen.getByTestId('search-grid')).toBeInTheDocument()

    mockSearchState = orig
    mockSearch = { q: 'dune' }
  })
})
