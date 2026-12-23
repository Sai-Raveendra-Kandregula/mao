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
  it('returns null when inactive and renders collection cards when open', () => {
    const qc = new QueryClient()
    mockSearch = { collections_all: false }
    const { container, rerender } = render(
      <QueryClientProvider client={qc}>
        <CollectionsAllPreview />
      </QueryClientProvider>
    )
    expect(container.firstChild).toBeNull()

    mockSearch = { collections_all: true }
    rerender(
      <QueryClientProvider client={qc}>
        <CollectionsAllPreview />
      </QueryClientProvider>
    )
    expect(screen.getByText('Collections')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Marvel'))
    expect(navigateMock).toHaveBeenCalledWith({
      to: '.',
      search: expect.any(Function),
    })
    expect(navigateMock.mock.calls[0][0].search({ collections_all: true })).toEqual({
      collections_all: true,
      collection_id: 1,
      fromTrigger: 'home_collections_all',
    })

    // Close via back button
    fireEvent.click(screen.getAllByRole('button')[0])
    expect(navigateMock).toHaveBeenCalledTimes(2)
    expect(navigateMock.mock.calls[1][0].search({ collections_all: true, keep: 1 })).toEqual({ keep: 1 })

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
