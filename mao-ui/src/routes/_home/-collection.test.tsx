import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { CollectionPreview } from './-collection'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useSearch: () => ({ fromTrigger: 'home_collection' }),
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
  TitleGroup: ({
    title,
    description,
    hasTitleOpen,
  }: {
    title?: string
    description?: string
    hasTitleOpen?: boolean
  }) => (
    <div data-testid="title-group" data-has-title-open={String(Boolean(hasTitleOpen))}>
      <span>{title}</span>
      <span>{description}</span>
    </div>
  ),
}))

describe('CollectionPreview', () => {
  it('returns null when id is 0, renders TitleGroup when set, and forwards hasTitleOpen for focus restoration', () => {
    const { container, rerender } = render(<CollectionPreview id={0} />)
    expect(container.firstChild).toBeNull()

    rerender(<CollectionPreview id={5} hasTitleOpen={true} />)
    expect(screen.getByText('Dune Saga')).toBeInTheDocument()
    expect(screen.getByText('2 titles')).toBeInTheDocument()
    expect(screen.getByTestId('title-group')).toHaveAttribute('data-has-title-open', 'true')

    rerender(<CollectionPreview id={5} hasTitleOpen={false} />)
    expect(screen.getByTestId('title-group')).toHaveAttribute('data-has-title-open', 'false')
  })
})
