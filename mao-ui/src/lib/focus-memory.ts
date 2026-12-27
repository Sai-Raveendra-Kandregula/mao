import { useEffect, useRef, useState } from 'react'
import { dispatchMaoEvent } from '#lib/events'
import { SpatialNavigation, doesFocusableExist, getCurrentFocusKey, setFocus } from '#lib/spatial-navigation'

export interface SavedRouteFocus {
    focusKey: string
    scrollTop?: number
    carouselOffsets?: Record<string, number>
}

const routeFocusHistory = new Map<string, SavedRouteFocus[]>()

export function saveRouteFocus(
    key: string,
    focusKey: string,
    scrollTop?: number,
    carouselOffsets?: Record<string, number>
) {
    const stack = routeFocusHistory.get(key) ?? []
    const top = stack[stack.length - 1]
    if (top && top.focusKey === focusKey) {
        if (scrollTop !== undefined) {
            top.scrollTop = scrollTop
        }
        if (carouselOffsets !== undefined) {
            top.carouselOffsets = carouselOffsets
        }
    } else {
        const entry: SavedRouteFocus = { focusKey }
        if (scrollTop !== undefined) entry.scrollTop = scrollTop
        if (carouselOffsets !== undefined) entry.carouselOffsets = carouselOffsets
        stack.push(entry)
    }
    routeFocusHistory.set(key, stack)
}

export function getRouteFocusState(key: string): SavedRouteFocus | null {
    const stack = routeFocusHistory.get(key)
    if (!stack || stack.length === 0) return null
    return stack[stack.length - 1]
}

export function getRouteFocus(key: string): string | null {
    return getRouteFocusState(key)?.focusKey ?? null
}

export function popRouteFocus(key: string): string | null {
    const stack = routeFocusHistory.get(key)
    if (!stack || stack.length === 0) return null
    const popped = stack.pop() ?? null
    if (stack.length === 0) {
        routeFocusHistory.delete(key)
    }
    return popped?.focusKey ?? null
}

export function clearRouteFocus(key: string) {
    routeFocusHistory.delete(key)
}

export interface UseRouteFocusMemoryOptions {
    routeKey: string
    defaultFocusKey?: string | null
    ready?: boolean
    scrollContainerId?: string
    onRestored?: (focusKey: string) => void
}

/**
 * Tracks active focus via a passive `focusin` listener writing to a plain ref
 * (zero React re-renders on D-pad moves), saves `{ focusKey, scrollTop }` automatically
 * on unmount, and restores once on mount with instant scroll before `setFocus`.
 */
export function useRouteFocusMemory({
    routeKey,
    defaultFocusKey = null,
    ready = true,
    scrollContainerId,
    onRestored,
}: UseRouteFocusMemoryOptions) {
    const activeFocusRef = useRef<string | null>(null)
    const hasRestoredRef = useRef(false)
    const [isRestored, setIsRestored] = useState(() => !getRouteFocusState(routeKey))
    const onRestoredRef = useRef(onRestored)
    onRestoredRef.current = onRestored

    // Passive focusin tracking -> zero re-renders; saves active focus + scrollTop on unmount / routeKey change
    useEffect(() => {
        setIsRestored(!getRouteFocusState(routeKey))
        const handleFocusIn = (e: FocusEvent) => {
            const target = e.target as HTMLElement | null
            const fkEl = target?.closest<HTMLElement>('[data-focus-key]')
            const fk = fkEl?.getAttribute('data-focus-key') || getCurrentFocusKey()
            if (fk) {
                activeFocusRef.current = fk
            }
        }
        window.addEventListener('focusin', handleFocusIn, { passive: true, capture: true })
        return () => {
            window.removeEventListener('focusin', handleFocusIn, { capture: true })
            const fk = activeFocusRef.current
            if (fk) {
                const rawScroller = scrollContainerId
                    ? document.getElementById(scrollContainerId)
                    : null
                const scroller =
                    rawScroller?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]') ??
                    rawScroller
                const root: ParentNode = scroller ?? document
                const carouselOffsets: Record<string, number> = {}
                root.querySelectorAll<HTMLElement>('[data-carousel-role="window"][id]').forEach((el) => {
                    const offset = Number(el.dataset.carouselOffset ?? 0)
                    if (Number.isFinite(offset) && offset > 0) {
                        carouselOffsets[el.id] = offset
                    }
                })
                const savedScrollTop = scroller
                    ? scroller.hasAttribute('data-mao-scroll')
                        ? Number(scroller.dataset.scrollOffset ?? 0)
                        : scroller.scrollTop
                    : undefined
                saveRouteFocus(
                    routeKey,
                    fk,
                    Number.isFinite(savedScrollTop) ? savedScrollTop : undefined,
                    Object.keys(carouselOffsets).length > 0 ? carouselOffsets : undefined
                )
            }
            activeFocusRef.current = null
            hasRestoredRef.current = false
        }
    }, [routeKey, scrollContainerId])

    // Single-shot initial restoration on mount / once ready (retries briefly for async child rows)
    useEffect(() => {
        if (hasRestoredRef.current || !ready) return
        const saved = getRouteFocusState(routeKey)
        const targetKey = saved?.focusKey ?? defaultFocusKey
        if (!targetKey) return

        let attempts = 0
        const maxAttempts = saved?.focusKey ? 16 : 1
        let timer: ReturnType<typeof setTimeout> | null = null

        const attemptRestore = () => {
            attempts++
            SpatialNavigation.updateAllLayouts()

            const rawScroller = scrollContainerId
                ? document.getElementById(scrollContainerId)
                : null
            const scroller =
                rawScroller?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]') ??
                rawScroller

            if (saved?.scrollTop !== undefined && scroller) {
                if (scroller.hasAttribute('data-mao-scroll')) {
                    const targetTop = Math.round(saved.scrollTop)
                    const currentTop = Math.round(Number(scroller.dataset.scrollOffset ?? 0))
                    if (currentTop !== targetTop) {
                        dispatchMaoEvent('mao:scroll-restore', { top: targetTop }, undefined, scroller)
                    }
                } else if (typeof scroller.scrollTo === 'function') {
                    scroller.scrollTo({ top: saved.scrollTop, behavior: 'instant' })
                }
            }

            if (saved?.carouselOffsets) {
                const root: ParentNode = scroller ?? document
                for (const [carouselId, offset] of Object.entries(saved.carouselOffsets)) {
                    const targetOffset = Math.round(offset)
                    const el = Array.from(
                        root.querySelectorAll<HTMLElement>('[data-carousel-role="window"][id]')
                    ).find((node) => node.id === carouselId)
                    if (!el) continue
                    const current = Math.round(Number(el.dataset.carouselOffset ?? 0))
                    if (current !== targetOffset) {
                        dispatchMaoEvent('mao:carousel-restore', { offset: targetOffset }, undefined, el)
                    }
                }
            }

            const targetReady = doesFocusableExist(targetKey)
            if (!targetReady && attempts < maxAttempts) {
                timer = setTimeout(attemptRestore, 50)
                return
            }

            hasRestoredRef.current = true
            if (saved?.focusKey && typeof document !== 'undefined') {
                const el = document.querySelector(`[data-focus-key="${saved.focusKey}"]`) as HTMLElement | null
                el?.scrollIntoView({ block: 'center', behavior: 'instant' })
            }
            if (targetReady) {
                activeFocusRef.current = targetKey
                setFocus(targetKey)
            } else if (defaultFocusKey && doesFocusableExist(defaultFocusKey)) {
                activeFocusRef.current = defaultFocusKey
                setFocus(defaultFocusKey)
            }
            onRestoredRef.current?.(targetKey)
            setIsRestored(true)
        }

        timer = setTimeout(attemptRestore, 50)
        return () => {
            if (timer) clearTimeout(timer)
        }
    }, [routeKey, defaultFocusKey, ready, scrollContainerId])

    return { isRestored }
}
