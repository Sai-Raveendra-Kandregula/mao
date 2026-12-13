import { useFocusable, setFocus } from "@noriginmedia/norigin-spatial-navigation"
import { useEffect, type ComponentPropsWithoutRef } from "react"
import { Button } from "./ui/button"
import { isWebOS } from "#lib/platform"
import { useMaoScrollArea } from "./mao/perf-components/mao-scrollarea"

type FocusingButtonProps = {
  focusKey: string
  focusOnMount?: boolean
  focusable?: boolean
  onArrowPress?: (direction: string) => boolean
  blockScrollPosition ?: ScrollLogicalPosition 
} & ComponentPropsWithoutRef<typeof Button>

export function FocusingButton({
  focusKey,
  focusOnMount = false,
  focusable = true,
  onArrowPress,
  blockScrollPosition = 'center',
  className,
  ...buttonProps
}: FocusingButtonProps) {
  const maoScroll = useMaoScrollArea()
  const { ref, focused } = useFocusable<unknown, HTMLButtonElement>({
    focusKey,
    focusable,
    onEnterPress: () => {
      ref.current?.click()
    },
    onFocus: () => {
      const el = ref.current
      if (!el) return
      el.focus({ preventScroll: true })
      const hero = el.closest<HTMLElement>('[data-hero="true"], #title-hero')
      if (hero) {
        if (maoScroll) {
          maoScroll.scrollToElement(hero, { block: 'start' })
        } else {
          hero.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          })
        }
        return
      }
      if (maoScroll) {
        maoScroll.scrollToElement(el, { block: blockScrollPosition === 'end' ? 'nearest' : blockScrollPosition })
      } else {
        el.scrollIntoView({
          behavior: 'smooth',
          block: blockScrollPosition,
        })
      }
    },
    onArrowPress,
  })

  useEffect(() => {
    if (!focusOnMount) return
    const timer = setTimeout(() => {
      setFocus(focusKey)
    }, 150)
    return () => clearTimeout(timer)
  }, [focusOnMount, focusKey])

  return (
    <Button
      ref={ref}
      className={[
        isWebOS()
          ? 'transition-none!'
          : 'will-change-transform transform-gpu transition-transform! duration-100 ease-out',
        focused ? 'ring-2 ring-white scale-105' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      {...buttonProps}
    />
  )
}