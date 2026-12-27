import { StrictMode, createElement, type ReactNode } from 'react'
import { renderHook, act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

const setFocusMock = vi.fn()
const doesFocusableExistMock = vi.fn((_key: string) => true)
const getCurrentFocusKeyMock = vi.fn<() => string | null>(() => null)

vi.mock('#lib/spatial-navigation', () => ({
  setFocus: (...args: any[]) => setFocusMock(...args),
  doesFocusableExist: (key: string) => doesFocusableExistMock(key),
  getCurrentFocusKey: () => getCurrentFocusKeyMock(),
  SpatialNavigation: {
    updateAllLayouts: vi.fn(),
  },
}))

import {
  clearRouteFocus,
  getRouteFocus,
  getRouteFocusState,
  popRouteFocus,
  saveRouteFocus,
  useRouteFocusMemory,
} from './focus-memory'

describe('focus-memory', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setFocusMock.mockClear()
    doesFocusableExistMock.mockReturnValue(true)
    getCurrentFocusKeyMock.mockReturnValue(null)
    clearRouteFocus('/view-all-rating')
    clearRouteFocus('/collection-5')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('pushes, dedupes consecutive keys, peeks state, pops, and clears', () => {
    saveRouteFocus('/view-all-rating', 'MOVIE_A', 120)
    saveRouteFocus('/view-all-rating', 'MOVIE_A', 240)
    expect(getRouteFocus('/view-all-rating')).toBe('MOVIE_A')
    expect(getRouteFocusState('/view-all-rating')).toEqual({ focusKey: 'MOVIE_A', scrollTop: 240 })

    saveRouteFocus('/view-all-rating', 'MOVIE_B', 400)
    expect(getRouteFocus('/view-all-rating')).toBe('MOVIE_B')
    expect(popRouteFocus('/view-all-rating')).toBe('MOVIE_B')
    expect(getRouteFocus('/view-all-rating')).toBe('MOVIE_A')

    clearRouteFocus('/view-all-rating')
    expect(getRouteFocus('/view-all-rating')).toBeNull()
    expect(getRouteFocusState('/view-all-rating')).toBeNull()
  })

  it('tracks active focus via focusin, saves on unmount, and restores once on remount', () => {
    const scroller = document.createElement('div')
    scroller.id = 'test-scroll'
    Object.defineProperty(scroller, 'scrollTop', { value: 300, writable: true, configurable: true })
    const scrollToSpy = vi.fn()
    scroller.scrollTo = scrollToSpy

    const btn = document.createElement('button')
    btn.setAttribute('data-focus-key', 'MOVIE_VIEW_ALL_99')
    scroller.appendChild(btn)
    document.body.appendChild(scroller)

    const { unmount } = renderHook(() =>
      useRouteFocusMemory({
        routeKey: '/view-all-rating',
        defaultFocusKey: 'MOVIE_VIEW_ALL_1',
        ready: true,
        scrollContainerId: 'test-scroll',
      })
    )

    // Initial mount restores defaultFocusKey once
    act(() => {
      vi.advanceTimersByTime(60)
    })
    expect(setFocusMock).toHaveBeenCalledWith('MOVIE_VIEW_ALL_1')

    // Focus moves to card 99 (no re-render), then route unmounts -> saved automatically
    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    unmount()
    expect(getRouteFocusState('/view-all-rating')).toEqual({
      focusKey: 'MOVIE_VIEW_ALL_99',
      scrollTop: 300,
    })

    // Remount restores saved scrollTop instantly and focuses card 99
    setFocusMock.mockClear()
    renderHook(() =>
      useRouteFocusMemory({
        routeKey: '/view-all-rating',
        defaultFocusKey: 'MOVIE_VIEW_ALL_1',
        ready: true,
        scrollContainerId: 'test-scroll',
      })
    )
    act(() => {
      vi.advanceTimersByTime(60)
    })
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 300, behavior: 'instant' })
    expect(setFocusMock).toHaveBeenCalledWith('MOVIE_VIEW_ALL_99')

    scroller.remove()
  })

  it('saves and restores when routeKey changes on the same mounted component (title -> title -> back)', () => {
    const scroller = document.createElement('div')
    scroller.id = 'title-preview-scroll'
    const viewport = document.createElement('div')
    viewport.setAttribute('data-slot', 'scroll-area-viewport')
    Object.defineProperty(viewport, 'scrollTop', { value: 520, writable: true, configurable: true })
    const scrollToSpy = vi.fn()
    viewport.scrollTo = scrollToSpy
    scroller.appendChild(viewport)

    const recCard = document.createElement('button')
    recCard.setAttribute('data-focus-key', 'MOVIE_SIMILAR_2')
    viewport.appendChild(recCard)
    document.body.appendChild(scroller)

    clearRouteFocus('/title-1')
    clearRouteFocus('/title-2')

    const { rerender } = renderHook(
      ({ routeKey }: { routeKey: string }) =>
        useRouteFocusMemory({
          routeKey,
          scrollContainerId: 'title-preview-scroll',
          ready: true,
        }),
      { initialProps: { routeKey: '/title-1' } }
    )

    // Focus recommendation card on /title-1 at scrollTop=520
    recCard.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))

    // Navigate /title-1 -> /title-2
    rerender({ routeKey: '/title-2' })
    expect(getRouteFocusState('/title-1')).toEqual({
      focusKey: 'MOVIE_SIMILAR_2',
      scrollTop: 520,
    })

    // Simulate /title-2 scrolling back to top
    Object.defineProperty(viewport, 'scrollTop', { value: 0, writable: true, configurable: true })
    scrollToSpy.mockClear()
    setFocusMock.mockClear()

    // Navigate back /title-2 -> /title-1
    rerender({ routeKey: '/title-1' })
    act(() => {
      vi.advanceTimersByTime(60)
    })

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 520, behavior: 'instant' })
    expect(setFocusMock).toHaveBeenCalledWith('MOVIE_SIMILAR_2')

    scroller.remove()
  })

  it('saves and restores carousel horizontal offsets via mao:carousel-restore before focusing', () => {
    const scroller = document.createElement('div')
    scroller.id = 'carousel-route-scroll'
    Object.defineProperty(scroller, 'scrollTop', { value: 410, writable: true, configurable: true })
    const scrollToSpy = vi.fn()
    scroller.scrollTo = scrollToSpy

    const carouselWin = document.createElement('div')
    carouselWin.id = 'CAROUSEL_CAST'
    carouselWin.setAttribute('data-carousel-role', 'window')
    carouselWin.dataset.carouselOffset = '640'

    const zeroCarouselWin = document.createElement('div')
    zeroCarouselWin.id = 'CAROUSEL_CREW'
    zeroCarouselWin.setAttribute('data-carousel-role', 'window')
    zeroCarouselWin.dataset.carouselOffset = '0'

    const castCard = document.createElement('button')
    castCard.setAttribute('data-focus-key', 'CAST_MEMBER_12')
    carouselWin.appendChild(castCard)
    scroller.appendChild(carouselWin)
    scroller.appendChild(zeroCarouselWin)
    document.body.appendChild(scroller)

    clearRouteFocus('/title-99')

    const { unmount } = renderHook(() =>
      useRouteFocusMemory({
        routeKey: '/title-99',
        scrollContainerId: 'carousel-route-scroll',
        ready: true,
      })
    )

    castCard.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    unmount()

    expect(getRouteFocusState('/title-99')).toEqual({
      focusKey: 'CAST_MEMBER_12',
      scrollTop: 410,
      carouselOffsets: { CAROUSEL_CAST: 640 },
    })

    // Simulate remount with carousel reset to 0 and item not yet virtualized on first tick
    carouselWin.dataset.carouselOffset = '0'
    let restoredEvents: number[] = []
    carouselWin.addEventListener('mao:carousel-restore', (e) => {
      const offset = (e as CustomEvent<{ offset: number }>).detail.offset
      restoredEvents.push(offset)
      carouselWin.dataset.carouselOffset = String(offset)
    })

    let existCalls = 0
    doesFocusableExistMock.mockImplementation((key: string) => {
      if (key === 'CAST_MEMBER_12') {
        existCalls++
        return existCalls >= 2
      }
      return true
    })
    setFocusMock.mockClear()

    renderHook(() =>
      useRouteFocusMemory({
        routeKey: '/title-99',
        scrollContainerId: 'carousel-route-scroll',
        ready: true,
      })
    )

    act(() => {
      vi.advanceTimersByTime(60)
    })
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 410, behavior: 'instant' })
    expect(restoredEvents).toEqual([640])
    expect(setFocusMock).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(60)
    })
    expect(restoredEvents).toEqual([640]) // did not re-dispatch once offset matched
    expect(setFocusMock).toHaveBeenCalledWith('CAST_MEMBER_12')

    scroller.remove()
  })

  it('does not overwrite saved focus, scrollTop, or carouselOffsets during StrictMode double-invoke', () => {
    const scroller = document.createElement('div')
    scroller.id = 'strict-scroll'
    Object.defineProperty(scroller, 'scrollTop', { value: 0, writable: true, configurable: true })
    const scrollToSpy = vi.fn()
    scroller.scrollTo = scrollToSpy

    const carouselWin = document.createElement('div')
    carouselWin.id = 'CAROUSEL_CAST'
    carouselWin.setAttribute('data-carousel-role', 'window')
    carouselWin.dataset.carouselOffset = '0'
    const restoredEvents: number[] = []
    carouselWin.addEventListener('mao:carousel-restore', (e) => {
      restoredEvents.push((e as CustomEvent<{ offset: number }>).detail.offset)
      carouselWin.dataset.carouselOffset = String((e as CustomEvent<{ offset: number }>).detail.offset)
    })

    const castCard = document.createElement('button')
    castCard.setAttribute('data-focus-key', 'CAST_MEMBER_42')
    carouselWin.appendChild(castCard)
    scroller.appendChild(carouselWin)
    document.body.appendChild(scroller)

    clearRouteFocus('/title-strict')
    saveRouteFocus('/title-strict', 'CAST_MEMBER_42', 780, { CAROUSEL_CAST: 600 })

    // Global Norigin focus key is still stale from previous route during mount
    getCurrentFocusKeyMock.mockReturnValue('STALE_PREVIOUS_ROUTE_KEY')

    // Simulate StrictMode mount -> cleanup -> remount before restore timer fires
    const first = renderHook(
      () =>
        useRouteFocusMemory({
          routeKey: '/title-strict',
          defaultFocusKey: 'TITLE_ACTION_PLAY',
          scrollContainerId: 'strict-scroll',
          ready: true,
        }),
      { wrapper: ({ children }: { children: ReactNode }) => createElement(StrictMode, null, children) }
    )
    first.unmount()

    renderHook(() =>
      useRouteFocusMemory({
        routeKey: '/title-strict',
        defaultFocusKey: 'TITLE_ACTION_PLAY',
        scrollContainerId: 'strict-scroll',
        ready: true,
      })
    )

    act(() => {
      vi.advanceTimersByTime(60)
    })

    expect(getRouteFocusState('/title-strict')).toEqual({
      focusKey: 'CAST_MEMBER_42',
      scrollTop: 780,
      carouselOffsets: { CAROUSEL_CAST: 600 },
    })
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 780, behavior: 'instant' })
    expect(restoredEvents).toEqual([600])
    expect(setFocusMock).toHaveBeenCalledWith('CAST_MEMBER_42')

    scroller.remove()
  })

  it('saves data-scroll-offset and restores TV MaoScrollArea via mao:scroll-restore', () => {
    const tvScroller = document.createElement('div')
    tvScroller.id = 'tv-route-scroll'
    tvScroller.setAttribute('data-mao-scroll', 'true')
    tvScroller.dataset.scrollOffset = '540'
    Object.defineProperty(tvScroller, 'scrollTop', { value: 0, writable: true, configurable: true })

    const btn = document.createElement('button')
    btn.setAttribute('data-focus-key', 'SHOW_EP_12')
    tvScroller.appendChild(btn)
    document.body.appendChild(tvScroller)

    clearRouteFocus('/show-7')

    const { unmount } = renderHook(() =>
      useRouteFocusMemory({
        routeKey: '/show-7',
        scrollContainerId: 'tv-route-scroll',
        ready: true,
      })
    )

    btn.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    unmount()

    expect(getRouteFocusState('/show-7')).toEqual({
      focusKey: 'SHOW_EP_12',
      scrollTop: 540,
    })

    // Simulate remount where TV scroller starts at 0
    tvScroller.dataset.scrollOffset = '0'
    const restoredTops: number[] = []
    tvScroller.addEventListener('mao:scroll-restore', (e) => {
      const top = (e as CustomEvent<{ top: number }>).detail.top
      restoredTops.push(top)
      tvScroller.dataset.scrollOffset = String(top)
    })

    renderHook(() =>
      useRouteFocusMemory({
        routeKey: '/show-7',
        scrollContainerId: 'tv-route-scroll',
        ready: true,
      })
    )

    act(() => {
      vi.advanceTimersByTime(60)
    })

    expect(restoredTops).toEqual([540])
    expect(setFocusMock).toHaveBeenCalledWith('SHOW_EP_12')

    tvScroller.remove()
  })
})
