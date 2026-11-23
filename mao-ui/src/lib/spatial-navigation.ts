import {
  init,
  useFocusable,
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

export {
  useFocusable,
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

function getActiveDialog(): HTMLElement | null {
  const dialog = document.querySelector('[role="dialog"], [data-slot="dialog-content"]')
  if (dialog && dialog instanceof HTMLElement) {
    const rect = dialog.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      return dialog
    }
  }
  return null
}

export function initSpatialNavigation(): () => void {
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

  const handleKeyDown = (e: KeyboardEvent) => {
    const keyCode = e.keyCode

    // WebOS Back button (461) or remote Escape
    if (keyCode === 461 || keyCode === 27) {
      const activeDialog = getActiveDialog()
      if (activeDialog) {
        e.preventDefault()
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true })
        )
        return
      }

      if (keyCode === 461) {
        e.preventDefault()
        const currentPath = window.location.pathname.replace(/\/+$/, '')

        // If at root '/' or empty, exit the webOS app
        if (!currentPath || currentPath === '') {
          const webos = (window as any).webOS
          if (webos && typeof webos.platformBack === 'function') {
            webos.platformBack()
          } else {
            window.close()
          }
          return
        }

        // In webOS, always navigate to parent '..' instead of last opened browser history
        if (currentPath.endsWith('/play')) {
          const parent = currentPath.replace(/\/play$/, '')
          router.navigate({ to: parent as any })
        } else {
          router.navigate({ to: '/' })
          setTimeout(() => {
            if (doesFocusableExist('HERO_SPOTLIGHT')) {
              setFocus('HERO_SPOTLIGHT')
            } else if (doesFocusableExist('NAV_HOME')) {
              setFocus('NAV_HOME')
            }
          }, 60)
        }
        return
      }
    }

    // Remote navigation fallback: If D-pad is pressed but no element is currently focused
    const isNavigationKey =
      keyCode === 37 ||
      keyCode === 38 ||
      keyCode === 39 ||
      keyCode === 40 ||
      keyCode === 13 ||
      keyCode === 28 ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'Left' ||
      e.key === 'Right' ||
      e.key === 'Up' ||
      e.key === 'Down' ||
      e.key === 'Enter'

    if (isNavigationKey && !getCurrentFocusKey()) {
      if (doesFocusableExist('HERO_SPOTLIGHT')) {
        setFocus('HERO_SPOTLIGHT')
      } else if (doesFocusableExist('NAV_HOME')) {
        setFocus('NAV_HOME')
      } else if (doesFocusableExist('NAV_LIBRARY')) {
        setFocus('NAV_LIBRARY')
      } else {
        setFocus(ROOT_FOCUS_KEY)
      }
    }
  }

  // Universal handler: when ANY element receives focus, scroll it into view centered
  const handleFocusIn = (e: FocusEvent) => {
    const target = e.target as HTMLElement | null
    if (!target || typeof target.scrollIntoView !== 'function') return

    if (target.closest('header')) {
      const scrollContainer = document.querySelector('[data-slot="scroll-area-viewport"]') || document.querySelector('main')?.parentElement
      if (scrollContainer && typeof scrollContainer.scrollTo === 'function') {
        scrollContainer.scrollTo({ top: 0, behavior: 'smooth' })
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
      return
    }

    target.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
      inline: 'nearest',
    })
  }

  window.addEventListener('keydown', handleKeyDown, true)
  window.addEventListener('focusin', handleFocusIn, true)

  return () => {
    window.removeEventListener('keydown', handleKeyDown, true)
    window.removeEventListener('focusin', handleFocusIn, true)
    // Do NOT destroy Norigin engine here; it is a singleton across the SPA lifecycle.
  }
}

