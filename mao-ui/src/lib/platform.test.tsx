import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { initPlatform, isWebOS, useIsWebOS } from './platform'

describe('platform detection', () => {
  const originalUserAgent = navigator.userAgent

  beforeEach(() => {
    sessionStorage.clear()
    document.documentElement.removeAttribute('data-platform')
    window.history.replaceState({}, '', '/')
    delete (window as unknown as Record<string, unknown>).PalmSystem
    delete (window as unknown as Record<string, unknown>).webOS
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (X11; Linux x86_64)',
    })
  })

  afterEach(() => {
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: originalUserAgent,
    })
  })

  it('returns false on standard desktop browser', () => {
    expect(isWebOS()).toBe(false)
    expect(initPlatform()).toBe(false)
    expect(document.documentElement.getAttribute('data-platform')).toBe('browser')
  })

  it('detects webOS via query parameter and persists session flag', () => {
    window.history.replaceState({}, '', '/?platform=webos')
    expect(isWebOS()).toBe(true)
    expect(sessionStorage.getItem('mao_platform')).toBe('webos')

    window.history.replaceState({}, '', '/')
    expect(isWebOS()).toBe(true)
  })

  it('detects webOS via webos=1 query parameter', () => {
    window.history.replaceState({}, '', '/?webos=1')
    expect(isWebOS()).toBe(true)
  })

  it('detects webOS via PalmSystem or webOS global', () => {
    ;(window as unknown as Record<string, unknown>).PalmSystem = {}
    expect(isWebOS()).toBe(true)
    sessionStorage.clear()
    delete (window as unknown as Record<string, unknown>).PalmSystem
    ;(window as unknown as Record<string, unknown>).webOS = {}
    expect(isWebOS()).toBe(true)
  })

  it('detects webOS via userAgent and sets data-platform attribute', () => {
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (Web0S; Linux/SmartTV)',
    })
    expect(initPlatform()).toBe(true)
    expect(document.documentElement.getAttribute('data-platform')).toBe('webos')
  })

  it('useIsWebOS returns detected platform and initializes attribute', () => {
    window.history.replaceState({}, '', '/?platform=webos')
    const { result } = renderHook(() => useIsWebOS())
    expect(result.current).toBe(true)
    expect(document.documentElement.getAttribute('data-platform')).toBe('webos')
  })
})
