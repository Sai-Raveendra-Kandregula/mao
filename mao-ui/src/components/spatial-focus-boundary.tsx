import { FocusContext, useFocusable } from "#lib/spatial-navigation"
import { useEffect } from "react"

export function SpatialFocusBoundary({
    focusKey,
    children,
}: {
    focusKey: string
    children: React.ReactNode
}) {
    const { ref, focusKey: boundaryKey, focusSelf } = useFocusable({
        focusKey,
        isFocusBoundary: true,
        trackChildren: true,
        saveLastFocusedChild: false,
    })

    useEffect(() => {
        const raf = requestAnimationFrame(() => focusSelf())
        return () => cancelAnimationFrame(raf)
    }, [focusSelf])

    return (
        <FocusContext.Provider value={boundaryKey}>
            <div ref={ref} className="block">
                {children}
            </div>
        </FocusContext.Provider>
    )
}