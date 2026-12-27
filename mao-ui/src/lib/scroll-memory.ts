const STORAGE_KEY = 'mao_home_scroll'

let initialized = false
let savedHomeScrollTop = 0
let savedHomeFocusKey: string | null = null
let persistTimer: ReturnType<typeof setTimeout> | null = null

function ensureInitialized() {
  if (initialized) return
  initialized = true
  if (typeof window === 'undefined') return
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as { scrollTop?: unknown; focusKey?: unknown }
    if (typeof parsed.scrollTop === 'number' && Number.isFinite(parsed.scrollTop)) {
      savedHomeScrollTop = Math.max(0, parsed.scrollTop)
    }
    if (typeof parsed.focusKey === 'string') {
      savedHomeFocusKey = parsed.focusKey
    }
  } catch {
    // Fall back to in-memory values if sessionStorage is unavailable
  }
}

function persist() {
  if (typeof window === 'undefined') return
  if (persistTimer) {
    clearTimeout(persistTimer)
  }
  persistTimer = setTimeout(() => {
    persistTimer = null
    try {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ scrollTop: savedHomeScrollTop, focusKey: savedHomeFocusKey })
      )
    } catch {
      // Ignore storage errors in restricted webviews
    }
  }, 150)
}

export function setSavedHomeScroll(scrollTop: number, focusKey?: string | null) {
  ensureInitialized()
  savedHomeScrollTop = Math.max(0, scrollTop)
  if (focusKey !== undefined) {
    savedHomeFocusKey = focusKey
  }
  persist()
}

export function saveCurrentHomeScroll(focusKey?: string | null) {
  if (typeof document === 'undefined') return
  const container =
    document.getElementById('home-scroll-container') ||
    document.querySelector('[data-slot="scroll-area-viewport"]') ||
    document.querySelector('[data-mao-scroll="true"]') ||
    document.querySelector('main')?.parentElement
  if (container) {
    const scrollTop =
      container instanceof HTMLElement && container.hasAttribute('data-mao-scroll')
        ? Number(container.dataset.scrollOffset ?? 0)
        : container.scrollTop
    setSavedHomeScroll(Number.isFinite(scrollTop) ? scrollTop : 0, focusKey)
  } else if (focusKey !== undefined) {
    setSavedHomeScroll(0, focusKey)
  }
}

export function getSavedHomeScroll() {
  ensureInitialized()
  return {
    scrollTop: savedHomeScrollTop,
    focusKey: savedHomeFocusKey,
  }
}

export function clearSavedHomeScroll() {
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = null
  }
  initialized = true
  savedHomeScrollTop = 0
  savedHomeFocusKey = null
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}
