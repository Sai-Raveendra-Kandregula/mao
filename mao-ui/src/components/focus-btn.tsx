import { useFocusable, setFocus } from "@noriginmedia/norigin-spatial-navigation"
import { useEffect, type ComponentPropsWithoutRef } from "react"
import { Button } from "./ui/button"
import { isWebOS } from "#lib/platform"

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
  const { ref, focused, focusSelf } = useFocusable<unknown, HTMLButtonElement>({
    focusKey,
    focusable,
    onEnterPress: () => {
      ref.current?.click()
    },
    onFocus: () => {
      ref.current?.focus()
      ref.current?.scrollIntoView({
        behavior: 'smooth',
        'block' : blockScrollPosition
      })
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