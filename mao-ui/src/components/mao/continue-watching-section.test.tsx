import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { ContinueWatchingSection } from './continue-watching-section'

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

describe('ContinueWatchingSection', () => {
  it('returns null when empty and renders section when movies are present', () => {
    const qc = new QueryClient()
    const { container, rerender } = render(
      <QueryClientProvider client={qc}>
        <ContinueWatchingSection movies={[]} />
      </QueryClientProvider>
    )
    expect(container.firstChild).toBeNull()

    rerender(
      <QueryClientProvider client={qc}>
        <ContinueWatchingSection
          movies={[
            {
              id: 3,
              title: 'Tenet',
              images: { backdrop_url: '/b/3.jpg', poster_url: '/p/3.jpg' },
              watch_progress: { position_seconds: 600, duration_seconds: 3600 },
            } as any,
            {
              id: 4,
              title: 'Dune',
              images: {},
            } as any,
          ]}
        />
      </QueryClientProvider>
    )
    expect(screen.getByText('Continue Watching')).toBeInTheDocument()
    expect(screen.getByAltText('Tenet')).toBeInTheDocument()
    expect(screen.getByText('Dune')).toBeInTheDocument()
  })
})
