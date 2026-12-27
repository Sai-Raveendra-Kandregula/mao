import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { CollectionsAllPreview } from './-collections-all'

const navigateMock = vi.fn()
let mockSearch: Record<string, any> = { collections_all: false }

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useSearch: () => mockSearch,
  }
})

let mockCollectionsState: any = {
  data: [{ id: 1, name: 'Marvel', movie_count: 4 }],
  isLoading: false,
}

vi.mock('../../api/generated/hooks/useListCollections', () => ({
  useListCollections: () => mockCollectionsState,
}))

vi.mock('#components/mao/collections-section', () => ({
  CollectionCard: ({ collection, onSelect }: any) => (
    <button type="button" onClick={() => onSelect(collection.id)}>
      {collection.name}
    </button>
  ),
}))

describe('CollectionsAllPreview', () => {
  it('renders collection cards, navigates to collection route, and handles loading/empty states', () => {
    const qc = new QueryClient()
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <CollectionsAllPreview />
      </QueryClientProvider>
    )
    expect(screen.getByText('Collections')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Marvel'))
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/collection-{$col_id}',
      params: { col_id: '1' },
      search: expect.any(Function),
    })
    expect(navigateMock.mock.calls[0][0].search({})).toEqual({
      fromTrigger: 'home_collections_all',
    })

    // Close via back button
    const backSpy = vi.spyOn(history, 'back').mockImplementation(() => {})
    fireEvent.click(screen.getAllByRole('button')[0])
    backSpy.mockRestore()

    // Loading & empty states
    const orig = mockCollectionsState
    mockCollectionsState = { data: undefined, isLoading: true }
    rerender(
      <QueryClientProvider client={qc}>
        <CollectionsAllPreview />
      </QueryClientProvider>
    )
    mockCollectionsState = { data: [], isLoading: false }
    rerender(
      <QueryClientProvider client={qc}>
        <CollectionsAllPreview />
      </QueryClientProvider>
    )
    expect(screen.getByText(/No collections/i)).toBeInTheDocument()
    mockCollectionsState = orig
  })
})
