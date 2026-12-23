import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { MoreLikeThisRow, YouMayAlsoLikeRow } from './title-recommendation-rows'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    createLink: (Comp: any) => ({ to: _to, search: _s, preload: _p, ...rest }: any) => (
      <Comp href="#" {...rest} />
    ),
    Link: ({ children, ...rest }: any) => <a href="#" {...rest}>{children}</a>,
  }
})

vi.mock('../../api/generated/hooks/useGetSimilarMovies', () => ({
  useGetSimilarMovies: () => ({
    data: {
      movies: [{ id: 2, title: 'Arrival', images: {} }],
    },
  }),
}))

vi.mock('../../api/generated/hooks/useGetRecommendedMovies', () => ({
  useGetRecommendedMovies: () => ({
    data: {
      recommended: [
        { id: 1, title: 'Self Movie', images: {} },
        { id: 2, title: 'Arrival', images: {} },
        { id: 3, title: 'Blade Runner 2049', images: {} },
      ],
    },
  }),
}))

describe('title-recommendation-rows', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders MoreLikeThisRow and filters out current/similar movies in YouMayAlsoLikeRow', () => {
    vi.useFakeTimers()
    const qc = new QueryClient()
    render(
      <QueryClientProvider client={qc}>
        <MoreLikeThisRow titleId={1} />
        <YouMayAlsoLikeRow titleId={1} />
      </QueryClientProvider>
    )

    act(() => {
      vi.advanceTimersByTime(60)
    })

    expect(screen.getByText('More like this')).toBeInTheDocument()
    expect(screen.getByText('Arrival')).toBeInTheDocument()
    expect(screen.getByText('You may also like')).toBeInTheDocument()
    expect(screen.getByText('Blade Runner 2049')).toBeInTheDocument()
    expect(screen.queryByText('Self Movie')).not.toBeInTheDocument()
  })
})
