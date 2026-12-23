import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { MaoScrollArea, useMaoScrollArea } from './mao-scrollarea'

vi.mock('#lib/platform', () => ({
  useIsWebOS: vi.fn(() => false),
}))

import { useIsWebOS } from '#lib/platform'

function ScrollProbe() {
  const api = useMaoScrollArea()
  return (
    <div>
      <button type="button" onClick={() => api?.scrollToTop(true)}>
        Top
      </button>
      <button type="button" onClick={() => api?.scrollBy(120, true)}>
        By
      </button>
      <button
        type="button"
        onClick={(e) => api?.scrollToElement(e.currentTarget, { block: 'center', instant: true })}
      >
        ToEl
      </button>
    </div>
  )
}

describe('MaoScrollArea', () => {
  it('supports desktop ScrollArea and TV transform scrolling', () => {
    vi.mocked(useIsWebOS).mockReturnValue(false)
    const { rerender } = render(
      <MaoScrollArea id="desktop-scroll">
        <ScrollProbe />
      </MaoScrollArea>
    )
    const root = document.getElementById('tv-scroll') || document.body.firstElementChild!
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({
      top: 0, bottom: 600, height: 600, left: 0, right: 800, width: 800, x: 0, y: 0, toJSON: () => {},
    })
    const btn = screen.getByText('ToEl')
    vi.spyOn(btn, 'getBoundingClientRect').mockReturnValue({
      top: 700, bottom: 750, height: 50, left: 0, right: 100, width: 100, x: 0, y: 700, toJSON: () => {},
    })
    const scrollIntoViewSpy = vi.fn()
    btn.scrollIntoView = scrollIntoViewSpy
    const viewport = document.querySelector<HTMLElement>("[data-slot='scroll-area-viewport']")!
    const viewportScrollToSpy = vi.spyOn(viewport, 'scrollTo')

    screen.getByText('Top').click()
    screen.getByText('By').click()
    btn.click()
    expect(scrollIntoViewSpy).not.toHaveBeenCalled()
    expect(viewportScrollToSpy).toHaveBeenCalled()
    expect(btn).toBeInTheDocument()
    vi.restoreAllMocks()

    vi.mocked(useIsWebOS).mockReturnValue(true)
    rerender(
      <MaoScrollArea id="tv-scroll">
        <ScrollProbe />
      </MaoScrollArea>
    )
    const tvRoot = document.getElementById('tv-scroll') || document.body.firstElementChild!
    vi.spyOn(tvRoot, 'getBoundingClientRect').mockReturnValue({
      top: 0, bottom: 600, height: 600, left: 0, right: 800, width: 800, x: 0, y: 0, toJSON: () => {},
    })
    const tvBtn = screen.getByText('ToEl')
    vi.spyOn(tvBtn, 'getBoundingClientRect').mockReturnValue({
      top: 700, bottom: 750, height: 50, left: 0, right: 100, width: 100, x: 0, y: 700, toJSON: () => {},
    })
    const tvContent = tvRoot.firstElementChild as HTMLElement | null
    if (tvContent) {
      Object.defineProperty(tvRoot, 'clientHeight', { value: 600, configurable: true })
      Object.defineProperty(tvContent, 'scrollHeight', { value: 1200, configurable: true })
    }

    screen.getByText('By').click()
    expect(tvContent?.style.transform ?? '').toContain('translate3d')
    screen.getByText('Top').click()
    expect(tvContent?.style.transform ?? '').toContain('translate3d(0, 0px, 0)')
    tvBtn.click()
    vi.restoreAllMocks()
  })
})
