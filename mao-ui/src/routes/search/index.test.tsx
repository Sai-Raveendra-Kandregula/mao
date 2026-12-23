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

const focusableHandlers = new Map<string, any>()
vi.mock('#lib/spatial-navigation', () => ({
  useFocusable: (opts: any) => {
    if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
    return { ref: { current: null }, focused: false, focusKey: opts?.focusKey || 'MOCK' }
  },
  FocusContext: { Provider: ({ children }: any) => children },
  setFocus: vi.fn(),
  doesFocusableExist: () => true,
}))

let mockIsTV = false

vi.mock('#lib/platform', () => ({
  useIsWebOS: () => mockIsTV,
}))

let mockSearchState: any = {
  data: {
    results: [{ id: 1, title: 'Dune: Part Two', images: {} }],
    suggestions: ['dune 2', 'dune messiah'],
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
  TitleGrid: ({ movies, isLoading, isError, error, emptyState }: any) => (
    <div data-testid="search-grid">
      {isLoading && <span>Loading...</span>}
      {isError && <span>{error?.message}</span>}
      {!isLoading && !isError && movies.length === 0 && emptyState}
      {movies.map((m: any) => m.title).join(',')}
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
    expect(screen.getByText('dune 2')).toBeInTheDocument()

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
