import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { Carousel, CarouselContent } from '#components/ui/carousel'
import { FocusableCarouselItem } from './focusable-carousel-item'

const focusableHandlers = new Map<string, any>()
vi.mock('#lib/spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/spatial-navigation')>()
  return {
    ...actual,
    useFocusable: (opts: any) => {
      focusableHandlers.set(opts.focusKey, opts)
      return actual.useFocusable(opts)
    },
  }
})

describe('FocusableCarouselItem', () => {
  it('renders default button and custom render element, triggering onFocus and onEnterPress', () => {
    const onEnter = vi.fn()
    const onFocus = vi.fn()
    render(
      <Carousel>
        <CarouselContent>
          <FocusableCarouselItem focusKey="ITEM_1" onEnterPress={onEnter} onFocus={onFocus}>
            <span>Default Item</span>
          </FocusableCarouselItem>
          <FocusableCarouselItem
            focusKey="ITEM_2"
            onFocus={onFocus}
            render={<a href="#custom">Custom Link</a>}
          />
        </CarouselContent>
      </Carousel>
    )

    act(() => {
      focusableHandlers.get('ITEM_1')?.onFocus?.()
      focusableHandlers.get('ITEM_2')?.onFocus?.()
    })

    fireEvent.click(screen.getByText('Default Item'))
    expect(onEnter).toHaveBeenCalledTimes(1)
    expect(onFocus).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Custom Link')).toHaveAttribute('href', '#custom')
  })
})
