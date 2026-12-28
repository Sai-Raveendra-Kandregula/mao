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
    return (
        <AnimatePresence>
            {open && (
                <CreditsPromptContent
                    key={mode}
                    mode={mode}
                    controlsVisible={controlsVisible}
                    inStagingContainer={inStagingContainer}
                    onOpenRecommendations={onOpenRecommendations}
                    onWatchCredits={onWatchCredits}
                />
            )}
        </AnimatePresence>
    )
}

interface CreditsPromptContentProps {
    mode: 'intro' | 'credits'
    controlsVisible: boolean
    inStagingContainer: boolean
    onOpenRecommendations: () => void
    onWatchCredits: () => void
}

function CreditsPromptContent({
    mode,
    controlsVisible,
    inStagingContainer,
    onOpenRecommendations,
    onWatchCredits,
}: CreditsPromptContentProps) {
    const isIntro = mode === 'intro'
    const [countdown, setCountdown] = useState(8)
    const [timerStopped, setTimerStopped] = useState(isIntro)
    const ignoreInitialFocusRef = useRef(true)
    const onOpenRecommendationsRef = useRef(onOpenRecommendations)
    onOpenRecommendationsRef.current = onOpenRecommendations

    useEffect(() => {
        let cancelled = false
        ignoreInitialFocusRef.current = true
        let clearFlagTimer: number | undefined
        const raf = window.requestAnimationFrame(() => {
            if (cancelled) return
            setFocus('CREDITS_PROMPT_RECOMMENDATIONS')
            clearFlagTimer = window.setTimeout(() => {
                ignoreInitialFocusRef.current = false
            }, 150)
        })
        return () => {
            cancelled = true
            window.cancelAnimationFrame(raf)
            if (clearFlagTimer !== undefined) {
                window.clearTimeout(clearFlagTimer)
            }
        }
    }, [])

    const stopTimer = useCallback(() => {
        setTimerStopped(true)
    }, [])

    useEffect(() => {
        if (isIntro || timerStopped) return
        if (countdown <= 0) {
            onOpenRecommendationsRef.current()
            return
        }
        const id = window.setTimeout(() => {
            setCountdown((c) => c - 1)
        }, 1000)
        return () => window.clearTimeout(id)
    }, [isIntro, timerStopped, countdown])

    const { ref, focusKey } = useFocusable({
        focusKey: 'CREDITS_PROMPT',
        focusable: true,
        trackChildren: true,
        preferredChildFocusKey: 'CREDITS_PROMPT_RECOMMENDATIONS',
    })

    return (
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
                    <span className="tabular-nums">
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
    )
}
