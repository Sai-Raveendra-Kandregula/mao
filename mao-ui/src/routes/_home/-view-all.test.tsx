import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { HeaderProvider } from '../../context/header'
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
  it('renders sorted section title and TitleGrid movies, and closes on back', async () => {
    const qc = new QueryClient()
    mockSearch = {}
    const { container, rerender } = render(
      <QueryClientProvider client={qc}>
        <HeaderProvider>
          <ViewAllPreview sort="rating" />
        </HeaderProvider>
      </QueryClientProvider>
    )
    expect(screen.getByText('Top Rated')).toBeInTheDocument()
    expect(screen.getByText('The Godfather')).toBeInTheDocument()

    await new Promise((r) => setTimeout(r, 100))
    expect(container.querySelector('[data-slot="scroll-area"]')).toHaveClass('opacity-100')

    fireEvent.click(screen.getAllByRole('button')[0])
    expect(navigateMock).toHaveBeenCalledWith({ to: '/' })
  })
})
