import { type ReactNode } from 'react'
import { useFocusable } from '#lib/spatial-navigation'
import { cn } from 'cn'
import { useMaoCarouselItem } from './perf-components/CSSCarousel'
import { useMaoScrollArea } from './perf-components/mao-scrollarea'

interface FocusableCardProps {
    focusKey: string
    onEnterPress?: () => void
    onArrowPress?: (direction: string) => boolean
    onFocus?: () => void
    className?: string
    children?: ReactNode
    focusRing ?: boolean
}

export function FocusableCard({
    focusKey,
    onEnterPress,
    onArrowPress,
    onFocus,
    className,
    children,
    focusRing = false,
}: FocusableCardProps) {
    const carousel = useMaoCarouselItem()
    const maoScroll = useMaoScrollArea()

    const { ref, focused } = useFocusable<HTMLDivElement>({
        focusKey,
        onEnterPress,
        onArrowPress: (direction) => {
            if (onArrowPress && onArrowPress(direction) === false) {
                return false
            }
            return carousel ? carousel.shouldAllowArrowPress(direction) : true
        },
        onFocus: () => {
            onFocus?.()
            if (ref.current) {
                ref.current.focus({ preventScroll: true })
                if (carousel) {
                    carousel.scrollToElement(ref.current)
                } else if (maoScroll) {
                    maoScroll.scrollToElement(ref.current, { block: 'center' })
                } else {
                    ref.current.scrollIntoView({
                        behavior: 'smooth',
                        block: 'center',
                        inline: 'nearest',
                    })
                }
            }
        },
    })

    const classNameWrapper = cn(
        'group block w-full select-none text-left focus:outline-none! cursor-pointer',
        'transition-transform duration-250 ease-out transform-gpu',
        'focus:will-change-transform hover:will-change-transform data-[focused=true]:will-change-transform',
        'focus:scale-106 hover:scale-106',
        focused && 'scale-106',
        focused && focusRing && "ring-2 ring-white",
        className
    )

    return (
        <div
            ref={ref}
            tabIndex={-1}
            className={classNameWrapper}
            data-focused={focused ? 'true' : undefined}
            data-focus-key={focusKey}
            onClick={(e)=> {
                if (!e.isDefaultPrevented()){
                    onEnterPress?.()
                }
            }}
        >
            {children}
        </div>
    )
}