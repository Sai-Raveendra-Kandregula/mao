import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'

let mockSearch: Record<string, any> = {}
let mockChildMatches: any[] = []

vi.mock('./-home-page', () => ({
  HomePage: () => <div data-testid="home-page" />,
}))

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: () => (opts: any) => {
      const r: any = {
        ...opts,
        options: opts,
        useSearch: () => mockSearch,
        update: () => r,
      }
      return r
    },
    Outlet: () => <div data-testid="home-outlet" />,
    useChildMatches: () => mockChildMatches,
  }
})

vi.mock('./_home/-title', () => ({ TitlePreview: () => <div data-testid="title-preview" /> }))
vi.mock('./_home/-collection', () => ({ CollectionPreview: () => <div data-testid="collection-preview" /> }))
vi.mock('./_home/-collections-all', () => ({ CollectionsAllPreview: () => <div data-testid="collections-all-preview" /> }))
vi.mock('./_home/-genre', () => ({ GenrePreview: () => <div data-testid="genre-preview" /> }))
vi.mock('./_home/-person', () => ({ PersonPreview: () => <div data-testid="person-preview" /> }))
vi.mock('./_home/-view-all', () => ({ ViewAllPreview: () => <div data-testid="view-all-preview" /> }))

vi.mock('#lib/spatial-navigation', () => ({
  SpatialFocusGroupContext: { Provider: ({ children }: any) => children },
  useFocusable: () => ({ ref: { current: null }, focused: false, focusKey: 'MOCK' }),
  FocusContext: { Provider: ({ children }: any) => children },
  setFocus: vi.fn(),
}))

import { Route } from './route'

describe('HomeLayoutRoute', () => {
  it('renders HomePage and Outlet', () => {
    const HomeLayout = (Route as any).options?.component || (Route as any).component
    expect(HomeLayout).toBeTypeOf('function')

    mockSearch = {}
    mockChildMatches = []
    render(<HomeLayout />)

    expect(screen.getByTestId('home-page')).toBeInTheDocument()
    expect(screen.getByTestId('home-outlet')).toBeInTheDocument()
  })

  it('renders bg-muted backdrop when a child route is active', () => {
    const HomeLayout = (Route as any).options?.component || (Route as any).component
    mockChildMatches = []
    const { rerender } = render(<HomeLayout />)
    expect(screen.queryByTestId('home-child-backdrop')).not.toBeInTheDocument()

    mockChildMatches = [{ id: 'child-1', routeId: '/_home/title-{$id}' }]
    rerender(<HomeLayout />)
    const backdrop = screen.getByTestId('home-child-backdrop')
    expect(backdrop).toBeInTheDocument()
    expect(backdrop).toHaveClass('bg-muted')
  })
})
