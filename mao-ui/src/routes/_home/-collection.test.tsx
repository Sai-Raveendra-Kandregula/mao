import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { CollectionPreview } from './-collection'

const navigateMock = vi.fn()
let mockSearch: Record<string, any> = { collection_id: 0 }

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useSearch: () => mockSearch,
  }
})

vi.mock('../../api/generated/hooks/useGetCollectionById', () => ({
  useGetCollectionById: () => ({
    data: {
      id: 5,
      name: 'Dune Saga',
      movie_count: 2,
      movies: [{ id: 1, title: 'Dune', images: {} }],
    },
  }),
}))

vi.mock('#components/mao/title-group', () => ({
  TitleGroup: ({ title, description, onClose }: { title?: string; description?: string; onClose?: () => void }) => (
    <div data-testid="title-group">
      <span>{title}</span>
      <span>{description}</span>
      <button type="button" onClick={onClose}>CloseGroup</button>
    </div>
  ),
}))

describe('CollectionPreview', () => {
  it('returns null when collection_id is 0 and renders TitleGroup when set', () => {
    mockSearch = { collection_id: 0 }
    const { container, rerender } = render(<CollectionPreview />)
    expect(container.firstChild).toBeNull()

    mockSearch = { collection_id: 5 }
    rerender(<CollectionPreview />)
    expect(screen.getByText('Dune Saga')).toBeInTheDocument()
    expect(screen.getByText('2 titles')).toBeInTheDocument()

    fireEvent.click(screen.getByText('CloseGroup'))
    expect(navigateMock).toHaveBeenCalled()
    const navArg = navigateMock.mock.calls[0][0]
    expect(navArg.search({ collection_id: 5, other: 1 })).toEqual({ other: 1 })
  })
})
