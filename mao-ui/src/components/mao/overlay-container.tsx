import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { FocusingButton } from '#components/focus-btn'
import { FocusContext } from '#lib/spatial-navigation'
import { type NextFocusResolver, useFocusable } from '@noriginmedia/norigin-spatial-navigation'
import { cn } from 'cn'
import { useHeaderContext } from '../../context/header'

export interface OverlayContainerProps {
    focusKey: string
    focusable?: boolean
    nextFocusResolver?: NextFocusResolver
    backFocusKey?: string
    onBackArrowPress?: (direction: string) => boolean
    showBackButton?: boolean
    title?: string
    description?: string
    isDialogActive?: boolean
    onClose?: () => void
    className?: string
    children: ReactNode
}

export function OverlayContainer({
    focusKey,
    focusable = true,
    nextFocusResolver,
    backFocusKey,
    onBackArrowPress,
    showBackButton = true,
    title,
    description,
    isDialogActive = true,
    onClose,
    className,
    children,
}: OverlayContainerProps) {
    const { type, setType } = useHeaderContext()
    const initialHeaderType = useRef(type)

    const { ref: containerRef, focusKey: resolvedFocusKey } = useFocusable<unknown, HTMLDivElement>({
        focusKey,
        isFocusBoundary: isDialogActive,
        focusable,
        trackChildren: true,
        nextFocusResolver,
    })

    useEffect(() => {
        setType('hidden')
        return () => {
            setType(initialHeaderType.current)
        }
    }, [])

    return (
        <FocusContext.Provider value={resolvedFocusKey}>
            <div
                ref={containerRef}
                // role={isDialogActive ? 'dialog' : undefined}
                aria-modal={isDialogActive ? 'true' : undefined}
                className={cn(
                    'fixed top-0 left-0 z-100 h-screen w-screen overflow-hidden bg-popover *:animate-home-fade-in',
                    className
                )}
                onKeyDown={(e) => {
                    if (e.key === "Escape" || e.key === "Back") {
                        e.stopPropagation()
                        onClose?.()
                    }
                }}
            >
                <div className="pointer-events-none absolute top-0 left-0 z-20 flex w-full items-center gap-4 bg-linear-to-b from-popover/90 via-popover/50 to-transparent px-8 pt-8 pb-8 lg:px-16">
                    {showBackButton && (
                        <FocusingButton
                            focusKey={backFocusKey || `${focusKey}_BACK`}
                            variant="ghost"
                            size="icon-lg"
                            onArrowPress={onBackArrowPress}
                            onClick={onClose}
                            className="pointer-events-auto rounded-full bg-black/40 text-white backdrop-blur-sm hover:bg-black/60"
                        >
                            <ArrowLeft className="size-6" />
                        </FocusingButton>
                    )}
                    <AnimatePresence>
                        {(title || description) && (
                            <motion.div
                                key="overlay-header-text"
                                initial={{ opacity: 0, y: -16 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -16 }}
                                transition={{ duration: 0.2, ease: 'easeOut' }}
                            >
                                {title && (
                                    <h2 className="text-2xl font-bold tracking-tight text-white drop-shadow-md md:text-3xl">
                                        {title}
                                    </h2>
                                )}
                                {description && (
                                    <p className="text-sm text-zinc-300 drop-shadow-sm">
                                        {description}
                                    </p>
                                )}
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                {children}
            </div>
        </FocusContext.Provider>
    )
}
