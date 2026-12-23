import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { FrozenOutlet } from './animated-outlet'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useRouter: () => ({ state: { matches: [] } }),
    useMatches: () => [{ id: 'match-1' }],
    RouterContextProvider: ({ children }: any) => <div data-testid="ctx">{children}</div>,
    Outlet: () => <div data-testid="outlet">Route Content</div>,
  }
})

describe('FrozenOutlet', () => {
  it('snapshots router matches and renders Outlet inside RouterContextProvider', () => {
    render(<FrozenOutlet />)
    expect(screen.getByTestId('ctx')).toBeInTheDocument()
    expect(screen.getByText('Route Content')).toBeInTheDocument()
  })
})
