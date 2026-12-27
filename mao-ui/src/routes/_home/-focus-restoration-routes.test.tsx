import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { clearRouteFocus, getRouteFocusState, saveRouteFocus } from '#lib/focus-memory'

const setFocusMock = vi.hoisted(() => vi.fn())
const doesFocusableExistMock = vi.hoisted(() => vi.fn((_key: string) => true))
const getCurrentFocusKeyMock = vi.hoisted(() => vi.fn<() => string | null>(() => null))
const loaderDataMock = vi.hoisted(() => ({ id: 5, genre_name: 'Action' }))
const navigateMock = vi.hoisted(() => vi.fn())

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: () => (options: any) => ({
      options,
      useLoaderData: () => loaderDataMock,
      useNavigate: () => navigateMock,
    }),
  }
})

vi.mock('#lib/spatial-navigation', () => ({
  setFocus: (...args: any[]) => setFocusMock(...args),
  doesFocusableExist: (key: string) => doesFocusableExistMock(key),
  getCurrentFocusKey: () => getCurrentFocusKeyMock(),
  SpatialNavigation: {
    updateAllLayouts: vi.fn(),
  },
}))

vi.mock('./-collection', () => ({
  CollectionPreview: ({ id }: { id: number }) => (
    <div data-testid="collection-preview">
      <button type="button" data-focus-key={`MOVIE_COLLECTION_${id}_99`}>Col Item</button>
    </div>
  ),
}))

vi.mock('./-genre', () => ({
  GenrePreview: ({ genre_name }: { genre_name: string }) => (
    <div data-testid="genre-preview">
      <button type="button" data-focus-key={`MOVIE_GENRE_${genre_name}_77`}>Genre Item</button>
    </div>
  ),
}))

vi.mock('./-collections-all', () => ({
  CollectionsAllPreview: () => (
    <div data-testid="all-collections-preview">
      <button type="button" data-focus-key="ALL_COLLECTION_CARD_8">All Col Item</button>
    </div>
  ),
}))

import { Route as CollectionRoute } from './collection-{$col_id}'
import { Route as GenreRoute } from './genre-{$genre_name}'
import { Route as AllCollectionsRoute } from './all-collections'

describe('route focus restoration wrappers', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setFocusMock.mockClear()
    doesFocusableExistMock.mockReturnValue(true)
    getCurrentFocusKeyMock.mockReturnValue('STALE_GLOBAL_KEY')
    clearRouteFocus('/collection-5')
    clearRouteFocus('/genre-Action')
    clearRouteFocus('/all-collections')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    {
      name: 'collection-{$col_id}',
      routeKey: '/collection-5',
      savedFocusKey: 'MOVIE_COLLECTION_5_99',
      Component: CollectionRoute.options.component as React.ComponentType,
      testId: 'collection-preview',
    },
    {
      name: 'genre-{$genre_name}',
      routeKey: '/genre-Action',
      savedFocusKey: 'MOVIE_GENRE_Action_77',
      Component: GenreRoute.options.component as React.ComponentType,
      testId: 'genre-preview',
    },
    {
      name: 'all-collections',
      routeKey: '/all-collections',
      savedFocusKey: 'ALL_COLLECTION_CARD_8',
      Component: AllCollectionsRoute.options.component as React.ComponentType,
      testId: 'all-collections-preview',
    },
  ])('$name restores saved focus, survives StrictMode cleanup, and fades in', ({ routeKey, savedFocusKey, Component, testId }) => {
    saveRouteFocus(routeKey, savedFocusKey)

    // Simulate StrictMode mount -> cleanup -> remount before restore timer fires
    const first = render(<Component />)
    first.unmount()

    expect(getRouteFocusState(routeKey)).toEqual({ focusKey: savedFocusKey })

    const { container } = render(<Component />)
    const wrapper = container.firstChild as HTMLElement
    expect(screen.getByTestId(testId)).toBeInTheDocument()
    expect(wrapper.className).toContain('opacity-0')

    act(() => {
      vi.advanceTimersByTime(60)
    })

    expect(setFocusMock).toHaveBeenCalledWith(savedFocusKey)
    expect(wrapper.className).toContain('opacity-100')
  })
})
