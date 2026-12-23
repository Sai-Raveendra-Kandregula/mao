import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { cn } from 'cn'
import { FocusingButton } from '#components/focus-btn'
import { FocusContext, setFocus, useFocusable } from '#lib/spatial-navigation'

export interface CreditsPromptProps {
    open: boolean
    mode?: 'intro' | 'credits'
    controlsVisible?: boolean
    inStagingContainer?: boolean
    onOpenRecommendations: () => void
    onWatchCredits: () => void
}

export function CreditsPrompt({
    open,
    mode = 'credits',
    controlsVisible = false,
    inStagingContainer = false,
    onOpenRecommendations,
    onWatchCredits,
}: CreditsPromptProps) {
    const isIntro = mode === 'intro'
    const [countdown, setCountdown] = useState(8)
    const [timerStopped, setTimerStopped] = useState(false)
    const ignoreInitialFocusRef = useRef(false)

    useEffect(() => {
        if (!open) return
        setCountdown(8)
        setTimerStopped(isIntro)
        ignoreInitialFocusRef.current = true
        let clearFlagTimer: number | undefined
        const raf = window.requestAnimationFrame(() => {
            setFocus('CREDITS_PROMPT_RECOMMENDATIONS')
            clearFlagTimer = window.setTimeout(() => {
                ignoreInitialFocusRef.current = false
            }, 150)
        })
        return () => {
            window.cancelAnimationFrame(raf)
            if (clearFlagTimer !== undefined) {
                window.clearTimeout(clearFlagTimer)
            }
        }
    }, [open, isIntro])

    const stopTimer = useCallback(() => {
        setTimerStopped(true)
    }, [])

    useEffect(() => {
        if (!open || isIntro || timerStopped) return
        if (countdown <= 0) {
            onOpenRecommendations()
            return
        }
        const id = window.setTimeout(() => {
            setCountdown((c) => c - 1)
        }, 1000)
        return () => window.clearTimeout(id)
    }, [open, isIntro, timerStopped, countdown, onOpenRecommendations])

    const { ref, focusKey } = useFocusable({
        focusKey: 'CREDITS_PROMPT',
        focusable: open,
        trackChildren: true,
    })

    return (
        <AnimatePresence>
            {open && (
                <FocusContext.Provider value={focusKey}>
                    <motion.div
                        ref={ref}
                        data-credits-prompt="true"
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 12 }}
                        transition={{ duration: 0.2, ease: 'easeOut' }}
                        onPointerMove={stopTimer}
                        className={cn(
                            'pointer-events-auto z-40 flex items-center gap-3',
                            inStagingContainer
                                ? 'absolute right-8 bottom-0 sm:right-12'
                                : cn(
                                      'fixed right-8 transition-[bottom] duration-200 ease-out sm:right-12',
                                      controlsVisible ? 'bottom-44 sm:bottom-48' : 'bottom-24 sm:bottom-28'
                                  )
                        )}
                    >
                        <FocusingButton
                            focusKey="CREDITS_PROMPT_RECOMMENDATIONS"
                            variant="default"
                            size="lg"
                            onFocus={() => {
                                if (!ignoreInitialFocusRef.current) {
                                    stopTimer()
                                }
                            }}
                            onClick={onOpenRecommendations}
                            className="h-11 bg-white px-5 text-sm font-semibold text-black shadow-lg hover:bg-white/90"
                        >
                            <span>
                                {isIntro
                                    ? 'Skip Intro'
                                    : timerStopped
                                      ? 'Skip Credits'
                                      : `Skip Credits (${countdown}s)`}
                            </span>
                        </FocusingButton>

                        <FocusingButton
                            focusKey="CREDITS_PROMPT_WATCH_CREDITS"
                            variant="outline"
                            size="lg"
                            onFocus={stopTimer}
                            onClick={onWatchCredits}
                            className="h-11 border-white/25 bg-black/70 px-5 text-sm font-medium text-white shadow-lg backdrop-blur-md hover:bg-black/85 hover:text-white"
                        >
                            {isIntro ? 'Dismiss' : 'Watch Credits'}
                        </FocusingButton>
                    </motion.div>
                </FocusContext.Provider>
            )}
        </AnimatePresence>
    )
}
