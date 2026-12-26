import { describe, expect, it, vi, beforeEach } from 'vite-plus/test'
import { render, fireEvent, waitFor } from '@testing-library/react'
import { AppExitConfirmDialog } from './app-exit-dialog'
import { FocusingButton } from './focus-btn'
import { initSpatialNavigation, setFocus, getCurrentFocusKey } from '#lib/spatial-navigation'

vi.mock('#lib/platform', () => ({
  isWebOS: () => true,
  useIsWebOS: () => true,
}))

describe('AppExitConfirmDialog focus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('moves focus from home element to Exit button on open and traps Up/Down between Exit and Cancel via default spatial nav', async () => {
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.tagName === 'BUTTON') {
        const txt = this.textContent?.trim()
        if (txt === 'Spotlight') {
          return { x: 100, y: 100, top: 100, left: 100, bottom: 140, right: 260, width: 160, height: 40, toJSON: () => {} } as DOMRect
        }
        if (txt === 'Exit') {
          return { x: 400, y: 300, top: 300, left: 400, bottom: 356, right: 640, width: 240, height: 56, toJSON: () => {} } as DOMRect
        }
        if (txt === 'Cancel') {
          return { x: 400, y: 368, top: 368, left: 400, bottom: 424, right: 640, width: 240, height: 56, toJSON: () => {} } as DOMRect
        }
      }
      return { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => {} } as DOMRect
    })

    initSpatialNavigation()
    try {

    const { rerender } = render(
      <div>
        <FocusingButton focusKey="HERO_SPOTLIGHT">Spotlight</FocusingButton>
        <AppExitConfirmDialog open={false} onOpenChange={vi.fn()} />
      </div>,
    )

    setFocus('HERO_SPOTLIGHT')
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Spotlight')
    })

    rerender(
      <div>
        <FocusingButton focusKey="HERO_SPOTLIGHT">Spotlight</FocusingButton>
        <AppExitConfirmDialog open={true} onOpenChange={vi.fn()} />
      </div>,
    )

    await new Promise((r) => setTimeout(r, 100))
    expect(getCurrentFocusKey()).toBe('APP_EXIT_CONFIRM_BUTTON')

    fireEvent.keyDown(document.activeElement || window, { key: 'ArrowDown', keyCode: 40, bubbles: true })
    await new Promise((r) => setTimeout(r, 100))
    expect(getCurrentFocusKey()).toBe('APP_EXIT_CANCEL_BUTTON')

    fireEvent.keyDown(document.activeElement || window, { key: 'ArrowUp', keyCode: 38, bubbles: true })
    await new Promise((r) => setTimeout(r, 100))
    expect(getCurrentFocusKey()).toBe('APP_EXIT_CONFIRM_BUTTON')

    // Pressing Up on Exit stays trapped inside dialog
    fireEvent.keyDown(document.activeElement || window, { key: 'ArrowUp', keyCode: 38, bubbles: true })
    await new Promise((r) => setTimeout(r, 100))
    expect(getCurrentFocusKey()).toBe('APP_EXIT_CONFIRM_BUTTON')
    } finally {
      rectSpy.mockRestore()
    }
  })
})
