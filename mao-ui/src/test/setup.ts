import '@testing-library/jest-dom/vitest'
import { init } from '@noriginmedia/norigin-spatial-navigation'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vite-plus/test'

vi.mock('@tanstack/react-virtual', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-virtual')>()
  return {
    ...actual,
    useVirtualizer: (options: Parameters<typeof actual.useVirtualizer>[0]) =>
      actual.useVirtualizer({
        initialRect: { width: 1280, height: 720 },
        observeElementRect: (instance, cb) => {
          const el = instance.scrollElement
          const rect = el?.getBoundingClientRect()
          if (rect && rect.width > 0) {
            cb({ width: rect.width, height: rect.height || 720 })
          } else {
            cb({ width: 1280, height: 720 })
          }
          return () => {}
        },
        ...options,
      }),
  }
})

init({
  debug: false,
  visualDebug: false,
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

if (typeof window !== 'undefined') {
  Element.prototype.animate = vi.fn().mockImplementation(() => ({
    finished: Promise.resolve(),
    cancel: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    finish: vi.fn(),
    reverse: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    onfinish: null,
    oncancel: null,
  })) as unknown as typeof Element.prototype.animate
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  }

  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn()
  }

  if (!HTMLElement.prototype.requestFullscreen) {
    HTMLElement.prototype.requestFullscreen = vi.fn().mockResolvedValue(undefined)
  }

  if (!document.exitFullscreen) {
    document.exitFullscreen = vi.fn().mockResolvedValue(undefined)
  }
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

if (typeof globalThis.IntersectionObserver === 'undefined') {
  globalThis.IntersectionObserver = class IntersectionObserver {
    readonly root = null
    readonly rootMargin = ''
    readonly thresholds = []
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  } as unknown as typeof IntersectionObserver
}
