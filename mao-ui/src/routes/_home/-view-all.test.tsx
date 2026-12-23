import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { ViewAllPreview } from './-view-all'

const navigateMock = vi.fn()
let mockSearch: Record<string, any> = { view_all_sort: 'rating' }

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useSearch: () => mockSearch,
  }
})

vi.mock('../../api/generated/hooks/useGetMoviesInfinite', () => ({
  useGetMoviesInfinite: () => ({
    data: { pages: [[{ id: 7, title: 'The Godfather', images: {} }]] },
    fetchNextPage: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

vi.mock('#components/mao/title-grid', () => ({
  TitleGrid: ({ movies }: any) => (
    <div data-testid="title-grid">{movies.map((m: any) => m.title).join(',')}</div>
  ),
}))

describe('ViewAllPreview', () => {
  it('renders sorted section title and TitleGrid movies, and closes on back', () => {
    const qc = new QueryClient()
    mockSearch = {}
    const { container, rerender } = render(
      <QueryClientProvider client={qc}>
        <ViewAllPreview />
      </QueryClientProvider>
    )
    expect(container.firstChild).toBeNull()

    mockSearch = { view_all_sort: 'rating' }
    rerender(
      <QueryClientProvider client={qc}>
        <ViewAllPreview />
      </QueryClientProvider>
    )

    expect(screen.getByText('Top Rated')).toBeInTheDocument()
    expect(screen.getByText('The Godfather')).toBeInTheDocument()

    mockSearch = { view_all_sort: 'recently_added', view_all_title: 'Recently Added' }
    rerender(
      <QueryClientProvider client={qc}>
        <ViewAllPreview />
      </QueryClientProvider>
    )
    expect(screen.getByText('Recently Added')).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button')[0])
    expect(navigateMock).toHaveBeenCalled()
    expect(
      navigateMock.mock.calls[0][0].search({
        view_all_sort: 'recently_added',
        view_all_title: 'Recently Added',
        other: 1,
      })
    ).toEqual({
      other: 1,
      view_all_sort: undefined,
      view_all_title: 'Recently Added',
    })
  })
})
