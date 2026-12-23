import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  clearSavedHomeScroll,
  getSavedHomeScroll,
  saveCurrentHomeScroll,
  setSavedHomeScroll,
} from './scroll-memory'

describe('scroll-memory', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    sessionStorage.clear()
    document.body.innerHTML = ''
    clearSavedHomeScroll()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('stores and retrieves scroll position and focusKey', () => {
    setSavedHomeScroll(320, 'CARD_42')
    expect(getSavedHomeScroll()).toEqual({ scrollTop: 320, focusKey: 'CARD_42' })

    vi.advanceTimersByTime(150)
    expect(JSON.parse(sessionStorage.getItem('mao_home_scroll') || '{}')).toEqual({
      scrollTop: 320,
      focusKey: 'CARD_42',
    })
  })

  it('clamps negative scrollTop to 0 and clears state', () => {
    setSavedHomeScroll(-50, 'HERO')
    expect(getSavedHomeScroll()).toEqual({ scrollTop: 0, focusKey: 'HERO' })

    clearSavedHomeScroll()
    expect(getSavedHomeScroll()).toEqual({ scrollTop: 0, focusKey: null })
    expect(sessionStorage.getItem('mao_home_scroll')).toBeNull()
  })

  it('saveCurrentHomeScroll reads from #home-scroll-container or falls back to focusKey', () => {
    saveCurrentHomeScroll('FALLBACK_KEY')
    expect(getSavedHomeScroll()).toEqual({ scrollTop: 0, focusKey: 'FALLBACK_KEY' })

    const el = document.createElement('div')
    el.id = 'home-scroll-container'
    Object.defineProperty(el, 'scrollTop', { value: 450, configurable: true })
    document.body.appendChild(el)

    saveCurrentHomeScroll('CARD_99')
    expect(getSavedHomeScroll()).toEqual({ scrollTop: 450, focusKey: 'CARD_99' })
  })
})
