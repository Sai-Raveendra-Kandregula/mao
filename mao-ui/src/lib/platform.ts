import { useEffect, useState } from 'react'

/**
 * Detects whether the app is running inside LG webOS TV (app or browser).
 */
export function isWebOS(): boolean {
  if (typeof window === 'undefined') return false

  // 1. Explicit query parameter (?platform=webos or ?webos=1)
  const params = new URLSearchParams(window.location.search)
  if (params.get('platform') === 'webos' || params.get('webos') === '1') {
    try {
      sessionStorage.setItem('mao_platform', 'webos')
    } catch (_) {}
    return true
  }

  // 2. Persisted session flag
  try {
    if (sessionStorage.getItem('mao_platform') === 'webos') {
      return true
    }
  } catch (_) {}

  // 3. webOS platform objects exposed by WebAppManager / PalmSystem
  if ('PalmSystem' in window || 'webOS' in window) {
    try {
      sessionStorage.setItem('mao_platform', 'webos')
    } catch (_) {}
    return true
  }

  // 4. User-Agent detection (LG SmartTV / webOS)
  const ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '') || ''
  if (/web0s|webos|smarttv|netcast/i.test(ua)) {
    try {
      sessionStorage.setItem('mao_platform', 'webos')
    } catch (_) {}
    return true
  }

  return false
}

/**
 * Initializes platform attributes on <html> element for CSS styling.
 */
export function initPlatform(): boolean {
  if (typeof window === 'undefined') return false
  const webos = isWebOS()
  if (webos) {
    document.documentElement.setAttribute('data-platform', 'webos')
  } else {
    document.documentElement.setAttribute('data-platform', 'browser')
  }
  return webos
}

/**
 * React hook to detect webOS TV environment.
 */
export function useIsWebOS(): boolean {
  const [webos, setWebos] = useState(() => isWebOS())

  useEffect(() => {
    const detected = isWebOS()
    setWebos(detected)
    initPlatform()
  }, [])

  return webos
}
