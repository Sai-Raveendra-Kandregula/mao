import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { CollectionCard, CollectionMoviesRow, CollectionsSection } from './collections-section'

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
    Link: ({ children, onClick, ...rest }: any) => (
      <a href="#" onClick={onClick} {...rest}>
        {children}
      </a>
    ),
  }
})

vi.mock('../../api/generated/hooks/useGetCollectionById', () => ({
  getCollectionByIdQueryOptions: ({ path }: { path: { id: number } }) => ({
    queryKey: ['collection', path.id],
    queryFn: async () => ({ id: path.id, movies: [{ id: 100 }] }),
  }),
  useGetCollectionById: () => ({
    data: {
      id: 5,
      name: 'Dune Collection',
      movies: [
        { id: 1, title: 'Dune', images: {} },
        { id: 2, title: 'Dune: Part Two', images: {} },
      ],
    },
  }),
}))

describe('collections-section', () => {
  it('renders CollectionCard and triggers onSelect', () => {
    const qc = new QueryClient()
    const onSelect = vi.fn()

    render(
      <QueryClientProvider client={qc}>
        <CollectionCard
          collection={{ id: 5, name: 'Dune Saga', movie_count: 2 } as any}
          selected={true}
          onSelect={onSelect}
        />
      </QueryClientProvider>
    )

    expect(screen.getByText('Dune Saga')).toBeInTheDocument()
    expect(screen.getByText('2 titles')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Dune Saga'))
    expect(onSelect).toHaveBeenCalledWith(5)
  })

  it('renders CollectionMoviesRow excluding specified movieId', () => {
    const qc = new QueryClient()
    ;(qc as any).query = vi.fn().mockResolvedValue({})
    ;(qc as any).prefetchQuery = vi.fn().mockResolvedValue({})
    render(
      <QueryClientProvider client={qc}>
        <CollectionMoviesRow collectionId={5} fromTrigger="title_1" excludeMovieId={1} />
      </QueryClientProvider>
    )
    expect(screen.queryByText('Dune')).not.toBeInTheDocument()
    expect(screen.getByText('Dune: Part Two')).toBeInTheDocument()
  })

  it('renders CollectionsSection with View All card when hasMore is true', () => {
    const qc = new QueryClient()
    ;(qc as any).query = vi.fn().mockResolvedValue({})
    render(
      <QueryClientProvider client={qc}>
        <CollectionsSection
          collections={[{ id: 5, name: 'Dune Saga', movie_count: 1 } as any]}
          hasMore={true}
          fromTrigger="home_collection"
        />
      </QueryClientProvider>
    )

    expect(screen.getByText('Collections')).toBeInTheDocument()
    expect(screen.getByText('1 title')).toBeInTheDocument()
    expect(screen.getByText('View All')).toBeInTheDocument()

    // Click View All & Collections header, plus spatial enter on CollectionCard and View All
    fireEvent.click(screen.getByText('View All'))
    fireEvent.click(screen.getByText('Collections'))
    act(() => {
      focusableHandlers.forEach((h) => {
        h.onFocus?.()
        h.onEnterPress?.()
      })
    })
  })
})
