import { createContext, useContext } from 'react'
import {
  init,
  useFocusable as useNoriginFocusable,
  FocusContext,
  setFocus,
  getCurrentFocusKey,
  doesFocusableExist,
  navigateByDirection,
  pause,
  resume,
  SpatialNavigation,
  GetBoundingClientRectAdapter,
  ROOT_FOCUS_KEY,
} from '@noriginmedia/norigin-spatial-navigation'
import { router } from '../router'
import { isWebOS } from './platform'
import { dispatchMaoEvent } from './events'

export interface SpatialFocusGroupContextValue {
  focusable: boolean
}

export const SpatialFocusGroupContext = createContext<SpatialFocusGroupContextValue>({
  focusable: true,
})

export function useFocusable<T = any>(
  config?: Parameters<typeof useNoriginFocusable<T>>[0]
) {
  const { focusable: groupFocusable } = useContext(SpatialFocusGroupContext)
  return useNoriginFocusable<T>({
    ...config,
    focusable: groupFocusable && (config?.focusable ?? true),
  })
}

let pendingLayoutRaf: number | null = null

/**
 * Coalesces multiple SpatialNavigation.updateAllLayouts() calls within the
 * same animation frame into a single layout sweep.
 */
export function scheduleLayoutUpdate() {
  if (typeof requestAnimationFrame === 'undefined') {
    SpatialNavigation.updateAllLayouts()
    return
  }
  if (pendingLayoutRaf !== null) return
  pendingLayoutRaf = requestAnimationFrame(() => {
    pendingLayoutRaf = null
    SpatialNavigation.updateAllLayouts()
  })
}

export {
  FocusContext,
  setFocus,
  getCurrentFocusKey,
  doesFocusableExist,
  navigateByDirection,
  pause,
  resume,
  SpatialNavigation,
  GetBoundingClientRectAdapter,
  ROOT_FOCUS_KEY,
}

let isInitialized = false

interface NavigationEntry {
  pathname: string
  search?: Record<string, any>
}

const navStack: NavigationEntry[] = []
let isNavigatingBack = false
let isTrackingInitialized = false

export function markNavigatingBack() {
  isNavigatingBack = true
}

export function canGoBackInApp(): boolean {
  return navStack.length > 0 && window.history.length > 1
}

export function initNavigationTracking() {
  if (isTrackingInitialized) return
  isTrackingInitialized = true

  // Seed with initial route (ignore /play so initial stack isn't poisoned)
  const loc = router.state.location
  const initialPath = (window.location.pathname || loc?.pathname || '/').replace(/\/+$/, '') || '/'
  if (!initialPath.endsWith('/play')) {
    navStack.push({
      pathname: initialPath,
      search: loc?.search,
    })
  }

  router.subscribe('onResolved', ({ toLocation }) => {
    if (isNavigatingBack) {
      isNavigatingBack = false
      return
    }

    const nextPath = toLocation.pathname.replace(/\/+$/, '') || '/'

    // Video player routes should never be recorded as historical destinations to "back" into
    if (nextPath.endsWith('/play')) {
      return
    }

    // When returning to root '/', reset the stack so Home is always the root base
    if (nextPath === '/') {
      navStack.length = 0
      navStack.push({
        pathname: '/',
        search: toLocation.search,
      })
      return
    }

    const lastEntry = navStack[navStack.length - 1]

    // If same path, update search params (e.g. video player settings or library filter changes)
    if (lastEntry && lastEntry.pathname === nextPath) {
      lastEntry.search = toLocation.search
      return
    }

    // Push new entry
    navStack.push({
      pathname: nextPath,
      search: toLocation.search,
    })
  })
}

export function getActiveDialog(): HTMLElement | null {
  const dialog = document.querySelector('[data-slot="select-content"][data-open], [role="dialog"], [data-slot="dialog-content"]')
  if (dialog && dialog instanceof HTMLElement) {
    const rect = dialog.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      return dialog
    }
  }
  return null
}

export function initSpatialNavigation(): () => void {
  initNavigationTracking()

  if (!isInitialized) {
    isInitialized = true

    // Initialize Norigin Spatial Navigation engine with getBoundingClientRect
    init({
      debug: false,
      visualDebug: false,
      shouldFocusDOMNode: true,
      domNodeFocusOptions: { preventScroll: true },
      layoutAdapter: GetBoundingClientRectAdapter,
      distanceCalculationMethod: 'corners',
      throttle: 0,
    })

    // Web, webOS, and Smart TV remote keycodes
    SpatialNavigation.setKeyMap({
      left: [37, 'ArrowLeft', 'Left'],
      up: [38, 'ArrowUp', 'Up'],
      right: [39, 'ArrowRight', 'Right'],
      down: [40, 'ArrowDown', 'Down'],
      enter: [13, 28, 'Enter'],
    })
  }

  let lastBackTime = 0

  const handleKeyDown = (e: KeyboardEvent) => {
    const keyCode = e.keyCode

    // WebOS Back button (461) or remote Escape (27)
    if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
      // 1. Ignore remote key repeats (user holding down Back button)
      if (e.repeat) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        return
      }

      // 2. Debounce back presses to prevent rapid bouncing or double triggers
      const now = Date.now()
      if (now - lastBackTime < 450) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        return
      }

      console.log("hereee")

      const activeDialog = getActiveDialog()
      if (activeDialog) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        lastBackTime = now

        // activeDialog.dispatchEvent(new CustomEvent('mao:close-dialog'))
        dispatchMaoEvent('mao:close-dialog', undefined)
        console.log("hereee 1")
        // console.log(activeDialog)
        return
      }

      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      lastBackTime = now

      const currentPath = (window.location.pathname || router.state.location?.pathname || '/').replace(/\/+$/, '') || '/'

      // In video player (/play), let player dismiss sub-overlays (e.g. chapters carousel) before exiting
      if (currentPath.endsWith('/play')) {
        const backEvent = dispatchMaoEvent("mao:player-back", undefined, {
          cancelable: true
        })
        if (backEvent.defaultPrevented) {
          return
        }
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => { })
          return
        }
        isNavigatingBack = true
        if (canGoBackInApp()) {
          window.history.back()
        }
        // if (canGoBackInApp()) {
        //   window.history.back()
        // } else {
        //   const prevSearch = (router.state.location?.search || {}) as any
        //   const from = prevSearch?.fromTrigger || ''
        //   router.navigate({
        //     to: '/',
        //     replace: true,
        //     search: {
        //       ...(prevSearch?.title_id ? { title_id: prevSearch.title_id } : {}),
        //       ...(from ? { fromTrigger: from } : {}),
        //     },
        //   } as any)
        // }
        return
      }

      if (currentPath === '/') {
        if (isWebOS()) {
          dispatchMaoEvent("mao:request-exit", undefined)
        }
        return
      }

      isNavigatingBack = true
      if (canGoBackInApp()) {
        window.history.back()
      }
      return

      // If TitlePreview modal is open (?title_id=...), close it instead of exiting
      const currentSearch = (router.state.location?.search || {}) as any
      if (currentSearch?.title_id) {
        isNavigatingBack = true
        if (canGoBackInApp()) {
          window.history.back()
        } else {
          router.navigate({
            to: currentPath,
            replace: true,
            search: (prev: any) => {
              const { title_id: _tid, ...rest } = prev || {}
              return rest
            },
          } as any)
        }
        return
      }

      // Pop in-memory navigation stack for other routes (discarding any /play or currentPath entries)
      while (
        navStack.length > 0 &&
        (navStack[navStack.length - 1].pathname === currentPath ||
          navStack[navStack.length - 1].pathname.endsWith('/play'))
      ) {
        navStack.pop()
      }

      if (navStack.length > 0) {
        const prev = navStack.pop()!
        isNavigatingBack = true
        router.navigate({
          to: prev.pathname,
          search: prev.search,
        } as any)
        return
      }

      // Fallback if stack has no prior entries: go to root '/'
      isNavigatingBack = true
      router.navigate({ to: '/' } as any)
      return
    }

    const target = e.target as HTMLElement | null
    const isTextInput = Boolean(
      target &&
      (target instanceof HTMLTextAreaElement ||
        target.isContentEditable ||
        (target instanceof HTMLInputElement &&
          !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color'].includes(
            (target.type || 'text').toLowerCase()
          )))
    )

    const isArrowLeft = keyCode === 37 || e.key === 'ArrowLeft' || e.key === 'Left'
    const isArrowRight = keyCode === 39 || e.key === 'ArrowRight' || e.key === 'Right'

    if (isTextInput && (isArrowLeft || isArrowRight)) {
      const inputEl = target as HTMLInputElement | HTMLTextAreaElement
      const hasSelection =
        typeof inputEl.selectionStart === 'number' && typeof inputEl.selectionEnd === 'number'
      if (!hasSelection) {
        e.stopPropagation()
        return
      }
      const atStart = inputEl.selectionStart === 0 && inputEl.selectionEnd === 0
      const atEnd =
        inputEl.selectionStart === inputEl.value.length &&
        inputEl.selectionEnd === inputEl.value.length
      if ((isArrowLeft && !atStart) || (isArrowRight && !atEnd)) {
        // Let native cursor movement work inside text inputs without Norigin intercepting Left/Right
        e.stopPropagation()
        return
      }
    }
  }

  window.addEventListener('keydown', handleKeyDown, true)

  return () => {
    window.removeEventListener('keydown', handleKeyDown, true)
    // Do NOT destroy Norigin engine here; it is a singleton across the SPA lifecycle.
  }
}

