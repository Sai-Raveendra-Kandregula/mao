import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'

let mockSearch: Record<string, any> = {}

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

import { Route } from './_home'

describe('HomeLayoutRoute', () => {
  it('renders Outlet and conditional overlay previews based on search params', () => {
    const HomeLayout = (Route as any).options?.component || (Route as any).component
    expect(HomeLayout).toBeTypeOf('function')

    mockSearch = {
      title_id: 1,
      collection_id: 2,
      genre_name: 'Action',
      person_id: 3,
      view_all_sort: 'rating',
      collections_all: true,
    }
    render(<HomeLayout />)

    expect(screen.getByTestId('home-outlet')).toBeInTheDocument()
    expect(screen.getByTestId('title-preview')).toBeInTheDocument()
    expect(screen.getByTestId('collection-preview')).toBeInTheDocument()
    expect(screen.getByTestId('collections-all-preview')).toBeInTheDocument()
    expect(screen.getByTestId('genre-preview')).toBeInTheDocument()
    expect(screen.getByTestId('person-preview')).toBeInTheDocument()
    expect(screen.getByTestId('view-all-preview')).toBeInTheDocument()
  })
})
