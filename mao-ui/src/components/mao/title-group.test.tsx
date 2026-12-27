import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { TitleGroup } from './title-group'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
    createLink: (Comp: any) => ({ to: _to, search: _s, preload: _p, ...rest }: any) => (
      <Comp href="#" {...rest} />
    ),
    Link: ({ children, ...rest }: any) => <a href="#" {...rest}>{children}</a>,
  }
})

vi.mock('../../api/generated/hooks/useGetMovieById', () => ({
  useGetMovieById: () => ({
    data: {
      id: 1,
      title: 'Dune',
      overview: 'Desert planet.',
      images: { backdrop_url: '/b/1.jpg' },
      tags: ['4K'],
    },
  }),
  getMovieByIdQueryOptions: ({ path }: { path: { id: number } }) => ({
    queryKey: ['movie', path.id],
    queryFn: async () => ({ id: path.id }),
  }),
}))

vi.mock('../../api/generated/hooks/useAddMovieToWatchlist', () => ({
  useAddMovieToWatchlist: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('../../api/generated/hooks/useRemoveMovieFromWatchlist', () => ({
  useRemoveMovieFromWatchlist: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('../../api/generated/hooks/useSetMovieReaction', () => ({
  useSetMovieReaction: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('../../api/generated/hooks/useDeleteMovieReaction', () => ({
  useDeleteMovieReaction: () => ({ mutate: vi.fn(), isPending: false }),
}))

describe('TitleGroup', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders group overlay, hero, and movie carousel, and calls onClose on back', async () => {
    vi.useFakeTimers()
    const onClose = vi.fn()
    const qc = new QueryClient()
    ;(qc as any).query = vi.fn()

    render(
      <QueryClientProvider client={qc}>
        <TitleGroup
          focusKey="COLLECTION_GROUP"
          title="Dune Collection"
          description="2 films"
          movies={[
            { id: 1, title: 'Dune', images: { backdrop_url: '/b/1.jpg' } } as any,
            { id: 2, title: 'Dune: Part Two', images: { backdrop_url: '/b/2.jpg' } } as any,
          ]}
          trigger="collection_5"
          hasNextPage={true}
          onLoadMore={vi.fn()}
          onClose={onClose}
        />
      </QueryClientProvider>
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400)
    })

    expect(screen.getByText('Dune Collection')).toBeInTheDocument()
    expect(screen.getByText('2 films')).toBeInTheDocument()

    // Hover second movie to trigger handleHoverMovie + onLoadMore
    const secondPoster = screen.getByText('Dune: Part Two')
    fireEvent.mouseEnter(secondPoster.closest('a')!)

    // Play and open info dialog
    fireEvent.click(screen.getByRole('button', { name: /play/i }))
    expect(navigateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/play',
        search: expect.objectContaining({ title_id: 1, fromTrigger: 'collection_5' }),
      })
    )

    const backButtons = screen.getAllByRole('button')
    fireEvent.click(backButtons[0])
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
