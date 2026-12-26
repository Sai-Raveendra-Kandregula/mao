import { isWebOS } from "#lib/platform"
import { SpatialNavigation, setFocus } from "#lib/spatial-navigation"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { FocusingButton } from "./focus-btn"
import { SpatialFocusBoundary } from "./spatial-focus-boundary"
import { useEffect } from "react"

function ExitDialogContent({
    onExit,
    onCancel,
}: {
    onExit: () => void
    onCancel: () => void
}) {
    useEffect(() => {
        const focusConfirm = () => {
            SpatialNavigation.updateAllLayouts()
            setFocus('APP_EXIT_CONFIRM_BUTTON')
        }
        const raf = requestAnimationFrame(focusConfirm)
        const timer = setTimeout(focusConfirm, 50)
        return () => {
            cancelAnimationFrame(raf)
            clearTimeout(timer)
        }
    }, [])

    return (
        <SpatialFocusBoundary
            focusKey="EXIT_DIALOG_CONTAINER"
            preferredChildFocusKey="APP_EXIT_CONFIRM_BUTTON"
        >
            <div
                className="flex flex-col gap-4"
                onKeyDown={(e) => {
                    const dirMap: Record<string, 'up' | 'down' | 'left' | 'right'> = {
                        ArrowUp: 'up',
                        Up: 'up',
                        ArrowDown: 'down',
                        Down: 'down',
                        ArrowLeft: 'left',
                        Left: 'left',
                        ArrowRight: 'right',
                        Right: 'right',
                    }
                    const dir = dirMap[e.key] ?? (e.keyCode === 38 ? 'up' : e.keyCode === 40 ? 'down' : e.keyCode === 37 ? 'left' : e.keyCode === 39 ? 'right' : undefined)
                    if (dir) {
                        e.preventDefault()
                        e.stopPropagation()
                        if (dir === 'down') {
                            setFocus('APP_EXIT_CANCEL_BUTTON')
                        } else if (dir === 'up') {
                            setFocus('APP_EXIT_CONFIRM_BUTTON')
                        }
                    }
                }}
            >
                <DialogHeader className="gap-2">
                    <DialogTitle className="text-xl font-bold text-white">Exit Mao</DialogTitle>
                    <DialogDescription className="text-sm text-zinc-400">
                        Are you sure you want to exit the application?
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter className="p-0 border-t-0">
                    <div className="w-full grid grid-cols-1 grid-rows-2 gap-3 p-5">
                        <FocusingButton
                            focusKey="APP_EXIT_CONFIRM_BUTTON"
                            focusOnMount
                            blockScrollPosition="disabled"
                            variant="outline"
                            onClick={onExit}
                            onArrowPress={(dir) => {
                                if (dir === 'down') {
                                    setFocus('APP_EXIT_CANCEL_BUTTON')
                                }
                                return false
                            }}
                            size="lg"
                            className="px-6 py-2 text-lg font-bold text-shadow-2xs bg-red-500/80! hover:bg-red-600/80! text-white transition-all cursor-pointer"
                            focusedProps={{
                                className: 'scale-103 bg-red-500/80!'
                            }}
                        >
                            Exit
                        </FocusingButton>
                        <FocusingButton
                            focusKey="APP_EXIT_CANCEL_BUTTON"
                            blockScrollPosition="disabled"
                            variant="outline"
                            size="lg"
                            onClick={onCancel}
                            onArrowPress={(dir) => {
                                if (dir === 'up') {
                                    setFocus('APP_EXIT_CONFIRM_BUTTON')
                                }
                                return false
                            }}
                            className="px-6 py-2 text-lg font-bold transition-all cursor-pointer"
                            focusedProps={{
                                className: 'scale-100'
                            }}
                        >
                            Cancel
                        </FocusingButton>
                    </div>
                </DialogFooter>
            </div>
        </SpatialFocusBoundary>
    )
}

export function AppExitConfirmDialog({
    open,
    onOpenChange,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
}) {
    const handleExit = () => {
        const webos = (window as any).webOS
        if (webos && typeof webos.platformBack === 'function') {
            try {
                webos.platformBack()
            } catch (_) { }
        }
        window.close()
    }

    if (!isWebOS()) {
        return null
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent showCloseButton={false} className="max-w-md p-6 rounded-2xl text-center will-change-auto">
                {open && (
                    <ExitDialogContent
                        onExit={handleExit}
                        onCancel={() => onOpenChange(false)}
                    />
                )}
            </DialogContent>
        </Dialog>
    )
}
