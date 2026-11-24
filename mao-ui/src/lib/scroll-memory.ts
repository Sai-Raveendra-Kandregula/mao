let savedHomeScrollTop = 0
let savedHomeFocusKey: string | null = null

export function setSavedHomeScroll(scrollTop: number, focusKey?: string | null) {
  savedHomeScrollTop = Math.max(0, scrollTop)
  if (focusKey !== undefined) {
    savedHomeFocusKey = focusKey
  }
}

export function getSavedHomeScroll() {
  return {
    scrollTop: savedHomeScrollTop,
    focusKey: savedHomeFocusKey,
  }
}

export function clearSavedHomeScroll() {
  savedHomeScrollTop = 0
  savedHomeFocusKey = null
}
