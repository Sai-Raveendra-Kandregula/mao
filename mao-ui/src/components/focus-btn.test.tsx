import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { MaoScrollArea } from './mao/perf-components/mao-scrollarea'
import { FocusingButton } from './focus-btn'

const focusableHandlers = new Map<string, any>()
vi.mock('@noriginmedia/norigin-spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noriginmedia/norigin-spatial-navigation')>()
  return {
    ...actual,
    useFocusable: (opts: any) => {
      focusableHandlers.set(opts.focusKey, opts)
      return actual.useFocusable(opts)
    },
  }
})

describe('FocusingButton', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders button children, handles click/focus/enter inside and outside MaoScrollArea', () => {
    const onClick = vi.fn()
    render(
      <>
        <MaoScrollArea>
          <div data-hero="true">
            <FocusingButton focusKey="HERO_BTN" onClick={onClick}>
              Hero Play
            </FocusingButton>
          </div>
          <FocusingButton focusKey="TEST_FOCUS_BTN" blockScrollPosition="end" onClick={onClick}>
            Play Now
          </FocusingButton>
        </MaoScrollArea>
        <div data-hero="true">
          <FocusingButton focusKey="PLAIN_HERO_BTN" onClick={onClick}>
            Plain Hero
          </FocusingButton>
        </div>
        <FocusingButton focusKey="PLAIN_BTN" blockScrollPosition="center" onClick={onClick}>
          Plain Btn
        </FocusingButton>
      </>
    )

    const plainBtn = screen.getByRole('button', { name: 'Plain Btn' })
    const scrollSpy = vi.fn()
    plainBtn.scrollIntoView = scrollSpy

    act(() => {
      focusableHandlers.get('HERO_BTN')?.onFocus?.()
      focusableHandlers.get('TEST_FOCUS_BTN')?.onFocus?.()
      focusableHandlers.get('PLAIN_HERO_BTN')?.onFocus?.()
      focusableHandlers.get('PLAIN_BTN')?.onFocus?.()
      focusableHandlers.get('TEST_FOCUS_BTN')?.onEnterPress?.()
    })

    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
    const btn = screen.getByRole('button', { name: 'Play Now' })
    fireEvent.click(btn)
    expect(onClick).toHaveBeenCalledTimes(2)
  })

  it('schedules focusOnMount without throwing on unmount', () => {
    vi.useFakeTimers()
    const { unmount } = render(
      <FocusingButton focusKey="TEST_MOUNT_BTN" focusOnMount={true}>
        Mounted
      </FocusingButton>
    )
    act(() => {
      vi.advanceTimersByTime(150)
    })
    unmount()
  })
})
