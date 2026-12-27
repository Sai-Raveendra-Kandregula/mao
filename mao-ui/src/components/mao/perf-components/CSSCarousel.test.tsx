import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { MaoCarousel, useMaoCarouselItem } from './CSSCarousel'

vi.mock('#lib/platform', () => ({
  useIsWebOS: vi.fn(() => false),
}))

import { useIsWebOS } from '#lib/platform'

const arrowResults: boolean[] = []
function CarouselChild({ label }: { label: string }) {
  const api = useMaoCarouselItem()
  return (
    <button
      type="button"
      onClick={(e) => {
        if (api) {
          arrowResults.push(api.shouldAllowArrowPress('up'))
          arrowResults.push(api.shouldAllowArrowPress('right'))
          api.scrollToElement(e.currentTarget, true)
        }
      }}
    >
      {label}
    </button>
  )
}

describe('MaoCarousel', () => {
  it('supports desktop and TV modes, wheel scroll, and arrow throttling', () => {
    arrowResults.length = 0
    vi.mocked(useIsWebOS).mockReturnValue(false)
    const { rerender, container } = render(
      <MaoCarousel id="TEST_CAROUSEL" align="center">
        <CarouselChild label="Card A" />
        <CarouselChild label="Card B" />
      </MaoCarousel>
    )

    const win = container.querySelector('[data-carousel-role="window"]') as HTMLElement
    const itemContainer = container.querySelector('[data-carousel-role="item-container"]') as HTMLElement
    vi.spyOn(win, 'getBoundingClientRect').mockReturnValue({
      left: 0, right: 800, width: 800, top: 0, bottom: 200, height: 200, x: 0, y: 0, toJSON: () => {},
    })
    Object.defineProperty(itemContainer, 'scrollWidth', { value: 1600, configurable: true })
    Object.defineProperty(win, 'clientWidth', { value: 800, configurable: true })
    win.scrollTo = vi.fn()
    const cardA = screen.getByText('Card A')
    vi.spyOn(cardA, 'getBoundingClientRect').mockReturnValue({
      left: 500, right: 700, width: 200, top: 0, bottom: 200, height: 200, x: 500, y: 0, toJSON: () => {},
    })

    fireEvent.click(cardA)
    expect(arrowResults).toEqual([true, true])
    expect(itemContainer.style.transform).toContain('translate3d')

    fireEvent.wheel(win, { deltaX: 150 })
    win.scrollLeft = 20
    fireEvent.scroll(win)
    expect(win.scrollLeft).toBe(0)

    const rightBtn = screen.queryByRole('button', { name: 'Scroll right' })
    if (rightBtn) fireEvent.click(rightBtn)
    const leftBtn = screen.queryByRole('button', { name: 'Scroll left' })
    if (leftBtn) fireEvent.click(leftBtn)

    vi.mocked(useIsWebOS).mockReturnValue(true)
    rerender(
      <MaoCarousel id="TEST_CAROUSEL_TV" align="nearest">
        <CarouselChild label="Card A" />
        <CarouselChild label="Card B" />
      </MaoCarousel>
    )
    fireEvent.click(screen.getByText('Card B'))
    fireEvent.click(screen.getByText('Card B'))
    expect(arrowResults.length).toBeGreaterThanOrEqual(4)
    vi.restoreAllMocks()
  })

  it('tracks data-carousel-offset and restores offset instantly on mao:carousel-restore', () => {
    vi.mocked(useIsWebOS).mockReturnValue(false)
    const { container } = render(
      <MaoCarousel id="RESTORE_CAROUSEL" align="nearest">
        <CarouselChild label="Card 1" />
        <CarouselChild label="Card 2" />
        <CarouselChild label="Card 3" />
      </MaoCarousel>
    )

    const win = container.querySelector('[data-carousel-role="window"]') as HTMLElement
    const itemContainer = container.querySelector('[data-carousel-role="item-container"]') as HTMLElement
    Object.defineProperty(itemContainer, 'scrollWidth', { value: 2000, configurable: true })
    Object.defineProperty(win, 'clientWidth', { value: 800, configurable: true })

    fireEvent.wheel(win, { deltaX: 150 })
    expect(win.dataset.carouselOffset).toBe('150')

    win.dispatchEvent(new CustomEvent('mao:carousel-restore', { detail: { offset: 320 } }))
    expect(win.dataset.carouselOffset).toBe('320')
    expect(itemContainer.style.transition).toBe('none')
    expect(itemContainer.style.transform).toBe('translate3d(-320px, 0, 0)')

    vi.restoreAllMocks()
  })

  it('scales auto-sized card width with root font-size for TV webOS vmax scaling', () => {
    const prevFontSize = document.documentElement.style.fontSize
    const prevWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { value: 1920, configurable: true })
    document.documentElement.style.fontSize = '21.2px'

    try {
      const { container } = render(
        <MaoCarousel id="TV_SCALE_CAROUSEL">
          <CarouselChild label="Poster 1" />
        </MaoCarousel>
      )
      const item = container.querySelector('[data-carousel-item="0"]') as HTMLElement
      expect(item.style.width).toBe('318px')
    } finally {
      document.documentElement.style.fontSize = prevFontSize
      Object.defineProperty(window, 'innerWidth', { value: prevWidth, configurable: true })
    }
  })
})
