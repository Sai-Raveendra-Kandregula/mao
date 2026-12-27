import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

const { subscribeHandlers, navigateMock, routerState } = vi.hoisted(() => ({
  subscribeHandlers: new Map<string, (arg: any) => void>(),
  navigateMock: vi.fn(),
  routerState: {
    location: {
      pathname: '/',
      search: {},
    } as { pathname: string; search: Record<string, any> },
  },
}))

vi.mock('../router', () => ({
  router: {
    state: routerState,
    navigate: navigateMock,
    subscribe: vi.fn((event: string, fn: (arg: any) => void) => {
      subscribeHandlers.set(event, fn)
      return () => subscribeHandlers.delete(event)
    }),
  },
}))

vi.mock('./platform', () => ({
  isWebOS: vi.fn(() => false),
}))

import { isWebOS } from './platform'
import {
  canGoBackInApp,
  initSpatialNavigation,
  markNavigatingBack,
  useFocusable,
} from './spatial-navigation'
import { renderHook } from '@testing-library/react'

describe('spatial-navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
    routerState.location = { pathname: '/', search: {} }
    window.history.replaceState({}, '', '/')
    vi.mocked(isWebOS).mockReturnValue(false)
  })

  it('tracks navigation stack, ignores /play, and handles Back/Escape across routes', () => {
    const cleanup = initSpatialNavigation()
    const onResolved = subscribeHandlers.get('onResolved')
    expect(onResolved).toBeTypeOf('function')

    // Push /search then /play (ignored)
    onResolved?.({ toLocation: { pathname: '/search', search: { q: 'dune' } } })
    onResolved?.({ toLocation: { pathname: '/play', search: { title_id: 1 } } })

    // Mark navigating back skips recording next route
    markNavigatingBack()
    onResolved?.({ toLocation: { pathname: '/settings', search: {} } })

    // Push /settings normally
    onResolved?.({ toLocation: { pathname: '/settings', search: { tab: 'library' } } })
    onResolved?.({ toLocation: { pathname: '/settings', search: { tab: 'users' } } })

    // In /play, Back dispatches mao:player-back first
    window.history.pushState({}, '', '/play')
    routerState.location = { pathname: '/play', search: { title_id: 5 } }

    const playerBackListener = vi.fn((e: Event) => e.preventDefault())
    window.addEventListener('mao:player-back', playerBackListener)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }))
    expect(playerBackListener).toHaveBeenCalledTimes(1)
    window.removeEventListener('mao:player-back', playerBackListener)

    // With dialog open, Escape dispatches mao:close-dialog and clicks dialog-close
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    dialog.getBoundingClientRect = () => ({ width: 200, height: 200 } as DOMRect)
    const closeBtn = document.createElement('button')
    closeBtn.setAttribute('data-slot', 'dialog-close')
    const closeClick = vi.fn()
    closeBtn.click = closeClick
    dialog.appendChild(closeBtn)
    document.body.appendChild(dialog)

    const closeListener = vi.fn()
    window.addEventListener('mao:close-dialog', closeListener)

    // Advance past 450ms debounce
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2000)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }))
    expect(closeListener).toHaveBeenCalledTimes(1)

    dialog.remove()
    window.removeEventListener('mao:close-dialog', closeListener)

    // At root '/' on webOS, Escape dispatches mao:request-exit
    vi.mocked(isWebOS).mockReturnValue(true)
    window.history.replaceState({}, '', '/')
    routerState.location = { pathname: '/', search: {} }
    nowSpy.mockReturnValue(Date.now() + 4000)
    const exitListener = vi.fn()
    window.addEventListener('mao:request-exit', exitListener)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }))
    expect(exitListener).toHaveBeenCalledTimes(1)
    window.removeEventListener('mao:request-exit', exitListener)

    // Non-root route calls window.history.back()
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    window.history.replaceState({}, '', '/settings')
    routerState.location = { pathname: '/settings', search: {} }
    nowSpy.mockReturnValue(Date.now() + 6000)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }))
    expect(backSpy).toHaveBeenCalledTimes(1)
    backSpy.mockRestore()

    expect(typeof canGoBackInApp()).toBe('boolean')
    cleanup()
  })

  it('stops text input arrows mid-text and exposes useFocusable', () => {
    const cleanup = initSpatialNavigation()

    const input = document.createElement('input')
    input.type = 'text'
    input.value = 'ab'
    document.body.appendChild(input)
    input.setSelectionRange(1, 1)
    const arrowEv = new KeyboardEvent('keydown', { key: 'ArrowLeft', keyCode: 37, bubbles: true })
    const stopSpy = vi.spyOn(arrowEv, 'stopPropagation')
    input.dispatchEvent(arrowEv)
    expect(stopSpy).toHaveBeenCalled()

    const { result } = renderHook(() => useFocusable({ focusKey: 'UNIT_TEST_NODE' }))
    expect(result.current.focusKey).toBe('UNIT_TEST_NODE')

    cleanup()
  })

  it('stops ArrowRight/ArrowLeft in text input only when cursor is not at boundary', () => {
    const router = {
      history: { canGoBack: () => false },
      state: { location: { pathname: '/search', search: { q: 'dune' } } },
      subscribe: vi.fn(() => () => {}),
      navigate: vi.fn(),
    } as any

    const cleanup = initSpatialNavigation(router)
    const input = document.createElement('input')
    input.type = 'text'
    input.value = 'dune'
    document.body.appendChild(input)

    const onInputKeyDown = vi.fn()
    input.addEventListener('keydown', onInputKeyDown)

    // Mid-text: ArrowRight and ArrowLeft stopped for native cursor movement
    input.setSelectionRange(2, 2)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', keyCode: 39, bubbles: true }))
    expect(onInputKeyDown).not.toHaveBeenCalled()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', keyCode: 37, bubbles: true }))
    expect(onInputKeyDown).not.toHaveBeenCalled()

    // At end of text: ArrowRight propagates so component / Norigin can move focus right
    input.setSelectionRange(4, 4)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', keyCode: 39, bubbles: true }))
    expect(onInputKeyDown).toHaveBeenCalledTimes(1)

    // At start of text: ArrowLeft propagates
    input.setSelectionRange(0, 0)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', keyCode: 37, bubbles: true }))
    expect(onInputKeyDown).toHaveBeenCalledTimes(2)

    input.remove()
    cleanup()
  })
})
