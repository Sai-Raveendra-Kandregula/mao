import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { CarouselItem } from '#components/ui/carousel'
import { useFocusable } from '#lib/spatial-navigation'
import { cn } from 'cn'

interface FocusableCarouselItemProps {
    focusKey: string
    onEnterPress?: () => void
    onArrowPress?: (direction: string) => boolean
    onFocus?: () => void
    className?: string
    innerClassName?: string
    render?: ReactElement<Record<string, any>>
    children?: ReactNode
}

export function FocusableCarouselItem({
    focusKey,
    onEnterPress,
    onArrowPress,
    onFocus,
    className,
    innerClassName,
    render,
    children,
}: FocusableCarouselItemProps) {
    const { ref, focused } = useFocusable({
        focusKey,
        onEnterPress,
        onArrowPress,
        onFocus: () => {
            onFocus?.()
            ref.current?.focus({ preventScroll: true })
            ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
        },
    })

    const mergedInnerClassName = cn(
        'group block w-full select-none text-left focus:outline-none! cursor-pointer',
        'scroll-ml-8 lg:scroll-ml-16 scroll-mr-8 lg:scroll-mr-16',
        'transition-transform duration-250 ease-out transform-gpu',
        'focus:will-change-transform hover:will-change-transform data-[focused=true]:will-change-transform',
        'focus:scale-106 hover:scale-106',
        focused && 'scale-106',
        innerClassName
    )

    const content = isValidElement(render) ? (
        cloneElement(render, {
            ref,
            'data-focused': focused ? 'true' : undefined,
            'data-focus-key': focusKey,
            className: cn(mergedInnerClassName, render.props.className),
            children: render.props.children ?? children,
        })
    ) : (
        <button
            ref={ref}
            data-focus-key={focusKey}
            type="button"
            data-mao-role="focusable-button"
            data-focused={focused ? 'true' : undefined}
            onClick={onEnterPress}
            className={mergedInnerClassName}
        >
            {children}
        </button>
    )

    return <CarouselItem className={className}>{content}</CarouselItem>
}
