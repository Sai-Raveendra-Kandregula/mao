import { useFocusable } from "@noriginmedia/norigin-spatial-navigation"
import { useEffect, type ComponentPropsWithoutRef } from "react"
import { Button } from "./ui/button"

type FocusingButtonProps = {
  focusKey: string
  focusOnMount?: boolean
  onArrowPress?: (direction: string) => boolean
  blockScrollPosition ?: ScrollLogicalPosition 
} & ComponentPropsWithoutRef<typeof Button>

export function FocusingButton({
  focusKey,
  focusOnMount = false,
  onArrowPress,
  blockScrollPosition = 'center',
  className,
  ...buttonProps
}: FocusingButtonProps) {
  const { ref, focused, focusSelf } = useFocusable<unknown, HTMLButtonElement>({
    focusKey,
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
      focusSelf()
    }, 50)
    return () => clearTimeout(timer)
  }, [focusOnMount, focusSelf])

  return (
    <Button
      ref={ref}
      className={[
        'will-change-transform transform-gpu transition-transform duration-200 ease-out',
        focused ? 'ring-2 ring-white scale-105' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      {...buttonProps}
    />
  )
}