import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { MovieSection } from './movie-section'

const navigateMock = vi.fn()
const focusableHandlers = vi.hoisted(() => new Map<string, any>())

vi.mock('@noriginmedia/norigin-spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noriginmedia/norigin-spatial-navigation')>()
  return {
    ...actual,
    useFocusable: (opts: any) => {
      if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
      return actual.useFocusable(opts)
    },
  }
})

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
    createLink: (Comp: any) => ({ to: _to, search: _s, preload: _p, ...rest }: any) => (
      <Comp href="#" {...rest} />
    ),
    Link: ({ children, onClick, ...rest }: any) => (
      <a href="#" onClick={onClick} {...rest}>
        {children}
      </a>
    ),
  }
})

describe('MovieSection', () => {
  it('renders loading skeletons, empty state, and movie list with View All card', () => {
    const qc = new QueryClient()
    ;(qc as any).query = vi.fn().mockResolvedValue({})
    const { container, rerender } = render(
      <QueryClientProvider client={qc}>
        <MovieSection title="Recently Added" movies={[]} isLoading={true} />
      </QueryClientProvider>
    )
    expect(screen.getByText('Recently Added')).toBeInTheDocument()

    rerender(
      <QueryClientProvider client={qc}>
        <MovieSection title="Recently Added" movies={[]} isLoading={false} />
      </QueryClientProvider>
    )
    expect(container.firstChild).toBeNull()

    rerender(
      <QueryClientProvider client={qc}>
        <MovieSection
          title="Top Rated"
          movies={[{ id: 1, title: 'Dune', images: {} } as any]}
          viewMoreSearch={{ sort: 'rating' }}
        />
      </QueryClientProvider>
    )
    expect(screen.getByText('Dune')).toBeInTheDocument()
    fireEvent.click(screen.getByText('View All').closest('a')!)
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/view-all-{$sort}',
      params: { sort: 'rating' },
      search: { fromTrigger: 'view_all_rating' },
    })

    // Trigger spatial focus/enter on View All
    expect(screen.getByText('Top Rated')).toBeInTheDocument()
    act(() => {
      focusableHandlers.forEach((h, key) => {
        if (key.includes('VIEW_ALL')) {
          h.onFocus?.()
          h.onEnterPress?.()
        }
      })
    })
  })
})
