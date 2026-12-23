import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { GenrePreview } from './-genre'

const navigateMock = vi.fn()
let mockSearch: Record<string, any> = { genre_name: '' }

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useSearch: () => mockSearch,
  }
})

vi.mock('../../api/generated/clients/getMovies', () => ({
  getMovies: vi.fn(async () => ({
    data: [{ id: 10, title: 'Mad Max', images: {} }],
    headers: new Headers({ 'X-Total-Count': '1' }),
  })),
}))

vi.mock('#components/mao/title-group', () => ({
  TitleGroup: ({ title, description, movies, onClose }: any) => (
    <div data-testid="title-group">
      <span>{title}</span>
      <span>{description}</span>
      <span>{movies.map((m: any) => m.title).join(',')}</span>
      <button type="button" onClick={onClose}>CloseGenre</button>
    </div>
  ),
}))

describe('GenrePreview', () => {
  it('returns null when genre_name is empty and loads movies for selected genre', async () => {
    const qc = new QueryClient()
    mockSearch = { genre_name: '' }
    const { container, rerender } = render(
      <QueryClientProvider client={qc}>
        <GenrePreview />
      </QueryClientProvider>
    )
    expect(container.firstChild).toBeNull()

    mockSearch = { genre_name: 'Action' }
    rerender(
      <QueryClientProvider client={qc}>
        <GenrePreview />
      </QueryClientProvider>
    )

    expect(screen.getByText('Action')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText('Mad Max')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('CloseGenre'))
    expect(navigateMock).toHaveBeenCalled()
    expect(navigateMock.mock.calls[0][0].search({ genre_name: 'Action', x: 2 })).toEqual({ x: 2 })
  })
})
