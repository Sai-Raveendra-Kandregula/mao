import { useFocusable } from "@noriginmedia/norigin-spatial-navigation"
import React, { useEffect, type ComponentPropsWithoutRef } from "react"
import { Button } from "./ui/button"
import { isWebOS } from "#lib/platform"
import { useMaoScrollArea } from "./mao/perf-components/mao-scrollarea"
import { LinkButton } from "./linkbutton"
import { cn } from "cn"

type FocusingButtonProps<T extends React.ElementType> = {
  focusKey: string
  focusOnMount?: boolean
  focusable?: boolean
  onArrowPress?: (direction: string) => boolean
  blockScrollPosition?: ScrollLogicalPosition | "disabled"
} & ComponentPropsWithoutRef<T> & {
  focusedProps ?: ComponentPropsWithoutRef<T>
}

export function FocusingButton({
  focusKey,
  focusOnMount = false,
  focusable = true,
  onArrowPress,
  blockScrollPosition = 'nearest',
  className,
  focusedProps,
  ...buttonProps
}: FocusingButtonProps<typeof Button>) {
  const maoScroll = useMaoScrollArea()
  const { ref, focused, focusSelf } = useFocusable<unknown, HTMLButtonElement>({
    focusKey,
    focusable,
    onEnterPress: () => {
      ref.current?.click()
    },
    onFocus: () => {
      const el = ref.current
      if (!el) return
      el.focus({ preventScroll: true })
      if (blockScrollPosition !== "disabled") {
        if (maoScroll) {
          maoScroll.scrollToElement(el, { block: blockScrollPosition })
        } else {
          el.scrollIntoView({
            behavior: 'smooth',
            block: blockScrollPosition,
          })
        }
      }
    },
    onArrowPress,
  })

  useEffect(() => {
    if (focusOnMount) {
      const raf = requestAnimationFrame(() => focusSelf())
      return () => cancelAnimationFrame(raf)
    }
  }, [focusOnMount, focusSelf])

  return (
    <Button
      ref={ref}
      data-focus-key={focusKey}
      data-mao-scroll-preference-block={blockScrollPosition}
      {...(focused ? focusedProps : {})}
      className={[
        isWebOS()
          ? 'transition-none!'
          : 'will-change-transform transform-gpu transition-transform! duration-100 ease-out',
        focused && cn('ring-2 ring-white scale-105', focusedProps?.className),
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      {...buttonProps}
    />
  )
}

export function FocusingLinkButton({
  focusKey,
  focusOnMount = false,
  focusable = true,
  onArrowPress,
  blockScrollPosition = 'nearest',
  focusedProps,
  ...buttonProps
}: FocusingButtonProps<typeof LinkButton>) {
  const maoScroll = useMaoScrollArea()
  const { ref, focused, focusSelf } = useFocusable<unknown, HTMLAnchorElement>({
    focusKey,
    focusable,
    onEnterPress: () => {
      ref.current?.click()
    },
    onFocus: () => {
      const el = ref.current
      if (!el) return
      el.focus({ preventScroll: true })
      if (blockScrollPosition !== "disabled") {
        if (maoScroll) {
          maoScroll.scrollToElement(el, { block: blockScrollPosition })
        } else {
          el.scrollIntoView({
            behavior: 'smooth',
            block: blockScrollPosition,
          })
        }
      }
    },
    onArrowPress,
  })

  useEffect(() => {
    if (focusOnMount) {
      const raf = requestAnimationFrame(() => focusSelf())
      return () => cancelAnimationFrame(raf)
    }
  }, [focusOnMount, focusSelf])

  return <LinkButton ref={ref} data-focused={String(focused)} {...buttonProps} {...(focused ? focusedProps : {})} />
}