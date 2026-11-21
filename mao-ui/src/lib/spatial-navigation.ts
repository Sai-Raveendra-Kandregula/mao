import { router } from '../router'

/**
 * Spatial Navigation Engine for TV D-Pad Remote Controls (webOS / Smart TVs)
 */

type Direction = 'up' | 'down' | 'left' | 'right'

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[role="button"]:not([aria-disabled="true"])',
].join(', ')

function isFocusable(el: HTMLElement): boolean {
  if (!el.isConnected) return false
  // Exclude scrollbars and scroll containers from TV focus
  if (
    el.getAttribute('data-slot')?.startsWith('scroll-area') ||
    el.getAttribute('role') === 'scrollbar' ||
    el.classList.contains('scroll-area') ||
    el.closest('[data-slot="scroll-area-scrollbar"]')
  ) {
    return false
  }
  return true
}

function isVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false
  const rect = el.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return false
  const style = window.getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false
  }
  return true
}

function getActiveDialog(): HTMLElement | null {
  const dialog = document.querySelector('[role="dialog"], [data-slot="dialog-content"]')
  if (dialog && dialog instanceof HTMLElement && isVisible(dialog)) {
    return dialog
  }
  return null
}

function getFocusableElements(container: HTMLElement | Document = document): HTMLElement[] {
  const elements = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
  return elements.filter((el) => isFocusable(el) && isVisible(el))
}

function calculateScore(
  curRect: DOMRect,
  candRect: DOMRect,
  direction: Direction
): number | null {
  const curCx = curRect.left + curRect.width / 2
  const curCy = curRect.top + curRect.height / 2
  const candCx = candRect.left + candRect.width / 2
  const candCy = candRect.top + candRect.height / 2

  let primaryDist = 0
  let crossDist = 0
  let hasOverlap = false

  switch (direction) {
    case 'right': {
      if (candCx <= curCx) return null
      primaryDist = candRect.left >= curRect.right ? candRect.left - curRect.right : candCx - curCx
      crossDist = Math.abs(candCy - curCy)
      hasOverlap = candRect.top < curRect.bottom && candRect.bottom > curRect.top
      break
    }
    case 'left': {
      if (candCx >= curCx) return null
      primaryDist = curRect.left >= candRect.right ? curRect.left - candRect.right : curCx - candCx
      crossDist = Math.abs(candCy - curCy)
      hasOverlap = candRect.top < curRect.bottom && candRect.bottom > curRect.top
      break
    }
    case 'down': {
      if (candCy <= curCy) return null
      primaryDist = candRect.top >= curRect.bottom ? candRect.top - curRect.bottom : candCy - curCy
      crossDist = Math.abs(candCx - curCx)
      hasOverlap = candRect.left < curRect.right && candRect.right > curRect.left
      break
    }
    case 'up': {
      if (candCy >= curCy) return null
      primaryDist = curRect.top >= candRect.bottom ? curRect.top - candRect.bottom : curCy - candCy
      crossDist = Math.abs(candCx - curCx)
      hasOverlap = candRect.left < curRect.right && candRect.right > curRect.left
      break
    }
  }

  // Cross axis distance is weighted heavier to favor straight moves over diagonal jumps
  let score = primaryDist + crossDist * 2.5
  if (hasOverlap) {
    score -= 150 // Strong bonus for straight in-line alignment
  }
  return score
}

export function navigateSpatial(direction: Direction): boolean {
  const activeDialog = getActiveDialog()
  const candidates = getFocusableElements(activeDialog || document)

  if (candidates.length === 0) return false

  let current = document.activeElement as HTMLElement | null

  // If nothing focused or body focused, focus first candidate or primary action
  if (!current || current === document.body || !candidates.includes(current)) {
    const defaultTarget =
      candidates.find((el) => el.hasAttribute('autofocus')) ||
      candidates.find((el) => el.tagName === 'BUTTON' || el.tagName === 'A') ||
      candidates[0]

    if (defaultTarget) {
      defaultTarget.focus()
      const snapItem = defaultTarget.closest<HTMLElement>('.snap-start, [data-snap="start"]')
      if (snapItem) {
        snapItem.scrollIntoView({ block: 'start', behavior: 'smooth' })
      } else {
        defaultTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
      }
      return true
    }
    return false
  }

  const curRect = current.getBoundingClientRect()
  let bestCandidate: HTMLElement | null = null
  let lowestScore = Infinity

  for (const candidate of candidates) {
    if (candidate === current) continue

    const candRect = candidate.getBoundingClientRect()
    const score = calculateScore(curRect, candRect, direction)

    if (score !== null && score < lowestScore) {
      lowestScore = score
      bestCandidate = candidate
    }
  }

  if (bestCandidate) {
    bestCandidate.focus()
    const snapItem = bestCandidate.closest<HTMLElement>('.snap-start, [data-snap="start"]')
    if (snapItem) {
      snapItem.scrollIntoView({ block: 'start', behavior: 'smooth' })
    } else {
      bestCandidate.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
    }
    return true
  }

  return false
}

export function initSpatialNavigation(): () => void {
  const handleKeyDown = (e: KeyboardEvent) => {
    const keyCode = e.keyCode

    // WebOS Back button (461)
    if (keyCode === 461) {
      e.preventDefault()
      const activeDialog = getActiveDialog()
      if (activeDialog) {
        // Close dialog by firing Escape
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }))
        return
      }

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
        // Any subpage (/library/title/:id, /search, /settings, /library) goes back to home '/'
        router.navigate({ to: '/' })
      }
      return
    }

    // Arrow keys
    let direction: Direction | null = null
    if (e.key === 'ArrowUp' || keyCode === 38) direction = 'up'
    else if (e.key === 'ArrowDown' || keyCode === 40) direction = 'down'
    else if (e.key === 'ArrowLeft' || keyCode === 37) direction = 'left'
    else if (e.key === 'ArrowRight' || keyCode === 39) direction = 'right'

    if (direction) {
      // Don't hijack horizontal arrows inside text inputs if user has cursor in the middle of text
      const active = document.activeElement
      if (
        active instanceof HTMLInputElement &&
        active.type === 'text' &&
        (direction === 'left' || direction === 'right')
      ) {
        const atStart = active.selectionStart === 0 && active.selectionEnd === 0
        const atEnd = active.selectionStart === active.value.length && active.selectionEnd === active.value.length
        if ((direction === 'left' && !atStart) || (direction === 'right' && !atEnd)) {
          return // Let native input handle text cursor navigation
        }
      }

      const moved = navigateSpatial(direction)
      if (moved) {
        e.preventDefault()
      }
    }

    // OK / Enter button on D-Pad (13)
    if (keyCode === 13 || e.key === 'Enter') {
      const active = document.activeElement as HTMLElement | null
      if (active && active !== document.body && !(active instanceof HTMLInputElement)) {
        // Ensure buttons/links receive click event on TV remote Enter
        active.click()
      }
    }
  }

  window.addEventListener('keydown', handleKeyDown)

  return () => {
    window.removeEventListener('keydown', handleKeyDown)
  }
}
