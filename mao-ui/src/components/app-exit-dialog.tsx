import { isWebOS } from "#lib/platform"
import { setFocus } from "#lib/spatial-navigation"
// import { useEffect } from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { cn } from "cn"
import { FocusingButton } from "./focus-btn"
import { SpatialFocusBoundary } from "./spatial-focus-boundary"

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

    // Listen for mao:close-dialog event (e.g. Back button pressed while dialog open)
    // useEffect(() => {
    //     const handleClose = () => {
    //         if (open) {
    //             onOpenChange(false)
    //         }
    //     }
    //     window.addEventListener('mao:close-dialog', handleClose)
    //     return () => window.removeEventListener('mao:close-dialog', handleClose)
    // }, [open, onOpenChange])

    if (!isWebOS()) {
        return null
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent showCloseButton={false} className="max-w-md p-6 rounded-2xl text-center will-change-auto">
                <SpatialFocusBoundary focusKey="EXIT_DIALOG_CONTAINER">
                    <div className="flex flex-col gap-4">
                        <DialogHeader className="gap-2">
                            <DialogTitle className="text-xl font-bold text-white">Exit Mao</DialogTitle>
                            <DialogDescription className="text-sm text-zinc-400">
                                Are you sure you want to exit the application?
                            </DialogDescription>
                        </DialogHeader>
                        <DialogFooter className="p-0 border-t-0">
                            <div className='w-full grid grid-cols-1 grid-rows-2 gap-3 p-5'>
                                    <FocusingButton
                                        focusKey='APP_EXIT_CONFIRM_BUTTON'
                                        focusOnMount
                                        blockScrollPosition="disabled"
                                        variant="destructive"
                                        onClick={handleExit}
                                        size={'lg'}
                                        className={cn(
                                            'px-6 py-2 text-base font-bold bg-red-600 hover:bg-red-700 text-white transition-all cursor-pointer',
                                            // isExitFocused && 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900 bg-red-500'
                                        )}
                                        onArrowPress={(direction) => {
                                            console.log("confirm button direction", direction)
                                            if (direction === 'down') {
                                                setFocus('APP_EXIT_CANCEL_BUTTON')
                                                return false
                                            }
                                            return false // keep focus trapped inside dialog
                                        }}
                                    >
                                        Exit
                                    </FocusingButton>
                                    <FocusingButton
                                        focusKey='APP_EXIT_CANCEL_BUTTON'
                                        blockScrollPosition="disabled"
                                        variant="outline"
                                        size={'lg'}
                                        onClick={() => onOpenChange(false)}
                                        className={cn(
                                            'px-6 py-2 text-base font-bold transition-all cursor-pointer',
                                            // isCancelFocused && 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900 bg-white text-black'
                                        )}
                                        onArrowPress={(direction) => {
                                            if (direction === 'up') {
                                                setFocus('APP_EXIT_CONFIRM_BUTTON')
                                                return false
                                            }
                                            return false // keep focus trapped inside dialog
                                        }}
                                    >
                                        Cancel
                                    </FocusingButton>
                            </div>
                        </DialogFooter>
                    </div>
                </SpatialFocusBoundary>
            </DialogContent>
        </Dialog>
    )
}