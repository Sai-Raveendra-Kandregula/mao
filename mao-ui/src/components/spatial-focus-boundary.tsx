import { FocusContext, setFocus, useFocusable } from "#lib/spatial-navigation"
import { useEffect } from "react"

export function SpatialFocusBoundary({
    focusKey,
    preferredChildFocusKey,
    children,
}: {
    focusKey: string
    preferredChildFocusKey?: string
    children: React.ReactNode
}) {
    const { ref, focusKey: boundaryKey } = useFocusable({
        focusKey,
        focusable: false,
        isFocusBoundary: true,
        trackChildren: true,
        saveLastFocusedChild: false,
        preferredChildFocusKey,
    })

    useEffect(() => {
        if (!preferredChildFocusKey) return
        const raf = requestAnimationFrame(() => {
            setFocus(preferredChildFocusKey)
        })
        return () => cancelAnimationFrame(raf)
    }, [preferredChildFocusKey])

    return (
        <FocusContext.Provider value={boundaryKey}>
            <div ref={ref} className="block">
                {children}
            </div>
        </FocusContext.Provider>
    )
}
