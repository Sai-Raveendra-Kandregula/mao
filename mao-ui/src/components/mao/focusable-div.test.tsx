import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { MaoCarousel } from './perf-components/CSSCarousel'
import { MaoScrollArea } from './perf-components/mao-scrollarea'
import { FocusableCard } from './focusable-div'

const focusableHandlers = vi.hoisted(() => new Map<string, any>())
vi.mock('@noriginmedia/norigin-spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noriginmedia/norigin-spatial-navigation')>()
  return {
    ...actual,
    useFocusable: (opts: any) => {
      if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
      return actual.useFocusable(opts)
    },
  }
})

describe('FocusableCard', () => {
  it('handles focus, arrow press, and enter inside carousel, scroll area, and standalone', () => {
    const onEnterPress = vi.fn()
    const onFocus = vi.fn()
    const onArrowPress = vi.fn(() => true)
    render(
      <>
        <MaoScrollArea>
          <MaoCarousel id="DIV_CAROUSEL">
            <FocusableCard focusKey="CARD_CAROUSEL" onEnterPress={onEnterPress} onFocus={onFocus} focusRing={true}>
              <span>Carousel Card</span>
            </FocusableCard>
          </MaoCarousel>
          <FocusableCard focusKey="CARD_SCROLL" onEnterPress={onEnterPress} onFocus={onFocus} onArrowPress={onArrowPress}>
            <span>Scroll Card</span>
          </FocusableCard>
        </MaoScrollArea>
        <FocusableCard focusKey="CARD_PLAIN" onEnterPress={onEnterPress} onFocus={onFocus}>
          <span>Plain Card</span>
        </FocusableCard>
      </>
    )

    expect(Array.from(focusableHandlers.keys())).toContain('CARD_CAROUSEL')
    act(() => {
      focusableHandlers.get('CARD_CAROUSEL').onFocus()
      focusableHandlers.get('CARD_CAROUSEL')?.onArrowPress?.('right')
      focusableHandlers.get('CARD_SCROLL')?.onFocus?.()
      focusableHandlers.get('CARD_SCROLL')?.onArrowPress?.('right')
      focusableHandlers.get('CARD_PLAIN')?.onFocus?.()
      focusableHandlers.get('CARD_PLAIN')?.onArrowPress?.('right')
    })

    const card = screen.getByText('Carousel Card').parentElement!
    fireEvent.click(card)
    expect(onEnterPress).toHaveBeenCalledTimes(1)
    expect(onFocus).toHaveBeenCalledTimes(3)
    expect(onArrowPress).toHaveBeenCalled()
  })
})
