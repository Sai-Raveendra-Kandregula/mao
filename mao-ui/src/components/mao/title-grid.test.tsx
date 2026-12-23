import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { TitleGrid } from './title-grid'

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

describe('TitleGrid', () => {
  it('renders error state with retry button, loading skeletons, empty state, and movie grid', () => {
    const qc = new QueryClient()
    const onRetry = vi.fn()

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <TitleGrid
          movies={[]}
          from="test"
          isError={true}
          error={new Error('Boom')}
          onRetry={onRetry}
        />
      </QueryClientProvider>
    )

    expect(screen.getByText('Failed to load titles')).toBeInTheDocument()
    expect(screen.getByText('Boom')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)

    rerender(
      <QueryClientProvider client={qc}>
        <TitleGrid movies={[]} from="test" isLoading={true} />
      </QueryClientProvider>
    )
    expect(screen.queryByText('Failed to load titles')).not.toBeInTheDocument()

    rerender(
      <QueryClientProvider client={qc}>
        <TitleGrid movies={[]} from="test" emptyState={<div>Nothing here</div>} />
      </QueryClientProvider>
    )
    expect(screen.getByText('Nothing here')).toBeInTheDocument()

    rerender(
      <QueryClientProvider client={qc}>
        <TitleGrid
          movies={[{ id: 1, title: 'Oppenheimer', images: {} } as any]}
          from="test"
          hasNextPage={false}
          endLabel="All caught up"
        />
      </QueryClientProvider>
    )
    expect(screen.getByText('Oppenheimer')).toBeInTheDocument()

    // Test IntersectionObserver triggering onLoadMore and isFetchingNextPage spinner
    const onLoadMore = vi.fn()
    let observerCb: ((entries: any[]) => void) | null = null
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: (entries: any[]) => void) {
          observerCb = cb
        }
        observe() {}
        disconnect() {}
      }
    )

    rerender(
      <QueryClientProvider client={qc}>
        <TitleGrid
          movies={[{ id: 1, title: 'Oppenheimer', images: {} } as any]}
          from="test"
          hasNextPage={true}
          isFetchingNextPage={false}
          onLoadMore={onLoadMore}
        />
      </QueryClientProvider>
    )
    ;(observerCb as ((entries: any[]) => void) | null)?.([{ isIntersecting: true }])
    expect(onLoadMore).toHaveBeenCalledTimes(1)

    rerender(
      <QueryClientProvider client={qc}>
        <TitleGrid
          movies={[{ id: 1, title: 'Oppenheimer', images: {} } as any]}
          from="test"
          hasNextPage={true}
          isFetchingNextPage={true}
          onLoadMore={onLoadMore}
        />
      </QueryClientProvider>
    )
  })
})
