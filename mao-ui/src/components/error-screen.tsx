import { useEffect, useRef } from 'react'
import { AlertCircle, RefreshCw, ArrowLeft } from 'lucide-react'
import { Button } from '#components/ui/button'
import { cn } from 'cn'
import { FocusContext, useFocusable, setFocus } from '#lib/spatial-navigation'

export interface ErrorScreenProps {
  title?: string
  message: string
  details?: string
  onRetry?: () => void
  onBack?: () => void
  onSecondary?: () => void
  secondaryLabel?: string
  isFullScreen?: boolean
}

export function extractErrorMessage(
  err: unknown,
  fallback = 'An unexpected error occurred'
): { message: string; details?: string } {
  if (!err) return { message: fallback }
  const anyErr = err as any
  const status = anyErr?.status ? `HTTP ${anyErr.status}` : undefined
  const serverMsg = anyErr?.data?.error || anyErr?.response?.data?.error
  const serverDetails =
    anyErr?.data?.details || anyErr?.response?.data?.details || anyErr?.statusText

  const message = serverMsg || anyErr?.message || fallback
  const details = serverDetails
    ? status
      ? `${status}: ${serverDetails}`
      : serverDetails
    : status || undefined

  return { message, details }
}

export function ErrorScreen({
  title = 'Playback Failed',
  message,
  details,
  onRetry,
  onBack,
  onSecondary,
  secondaryLabel,
  isFullScreen = true,
}: ErrorScreenProps) {
  const retryBtnRef = useRef<HTMLButtonElement | null>(null)
  const backBtnRef = useRef<HTMLButtonElement | null>(null)
  const secondaryBtnRef = useRef<HTMLButtonElement | null>(null)

  const { ref: containerRef, focusKey: containerFocusKey } = useFocusable({
    focusKey: 'ERROR_SCREEN_CONTAINER',
    isFocusBoundary: true,
    trackChildren: true,
  })

  const { ref: retryRef, focused: retryFocused } = useFocusable({
    focusKey: 'ERROR_ACTION_RETRY',
    focusable: Boolean(onRetry),
    onEnterPress: () => {
      onRetry?.()
    },
  })

  const { ref: secondaryRef, focused: secondaryFocused } = useFocusable({
    focusKey: 'ERROR_ACTION_SECONDARY',
    focusable: Boolean(onSecondary),
    onEnterPress: () => {
      onSecondary?.()
    },
  })

  const { ref: backRef, focused: backFocused } = useFocusable({
    focusKey: 'ERROR_ACTION_BACK',
    focusable: Boolean(onBack),
    onEnterPress: () => {
      onBack?.()
    },
  })

  useEffect(() => {
    const timer = setTimeout(() => {
      if (onRetry) {
        setFocus('ERROR_ACTION_RETRY')
        retryBtnRef.current?.focus()
      } else if (onSecondary) {
        setFocus('ERROR_ACTION_SECONDARY')
        secondaryBtnRef.current?.focus()
      } else if (onBack) {
        setFocus('ERROR_ACTION_BACK')
        backBtnRef.current?.focus()
      }
    }, 50)
    return () => clearTimeout(timer)
  }, [onRetry, onSecondary, onBack])

  return (
    <FocusContext.Provider value={containerFocusKey}>
      <div
        ref={containerRef}
        className={cn(
          'flex items-center justify-center p-6 select-none z-150',
          isFullScreen
            ? 'fixed inset-0 w-screen h-screen bg-black/90 backdrop-blur-md'
            : 'w-full h-full min-h-[300px]'
        )}
      >
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-8 max-w-lg w-full shadow-2xl flex flex-col items-center text-center space-y-5">
          <div className="size-14 rounded-full bg-zinc-800/80 border border-zinc-700/50 flex items-center justify-center text-zinc-300">
            <AlertCircle className="size-7 text-zinc-400" />
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-white tracking-tight">{title}</h2>
            <p className="text-zinc-400 text-sm leading-relaxed max-w-md">{message}</p>
            {details && (
              <p className="text-xs text-zinc-400 bg-zinc-950/80 px-3 py-1.5 rounded border border-zinc-800/80 break-all max-w-md mt-2">
                {details}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 w-full justify-center">
            {onRetry && (
              <Button
                ref={(el) => {
                  retryRef.current = el
                  retryBtnRef.current = el
                }}
                variant="default"
                size="lg"
                onClick={onRetry}
                className={cn(
                  'cursor-pointer transition-all gap-2 font-semibold',
                  retryFocused && 'ring-2 ring-white scale-105 bg-white text-black'
                )}
              >
                <RefreshCw className="size-4" />
                Retry
              </Button>
            )}

            {onSecondary && secondaryLabel && (
              <Button
                ref={(el) => {
                  secondaryRef.current = el
                  secondaryBtnRef.current = el
                }}
                variant="outline"
                size="lg"
                onClick={onSecondary}
                className={cn(
                  'cursor-pointer transition-all border-zinc-700 text-zinc-300 hover:bg-zinc-800',
                  secondaryFocused && 'ring-2 ring-white scale-105 bg-white text-black font-semibold'
                )}
              >
                {secondaryLabel}
              </Button>
            )}

            {onBack && (
              <Button
                ref={(el) => {
                  backRef.current = el
                  backBtnRef.current = el
                }}
                variant={onRetry ? 'outline' : 'default'}
                size="lg"
                onClick={onBack}
                className={cn(
                  'cursor-pointer transition-all gap-2',
                  onRetry ? 'border-zinc-700 text-zinc-300 hover:bg-zinc-800' : 'font-semibold',
                  backFocused && 'ring-2 ring-white scale-105 bg-white text-black font-semibold'
                )}
              >
                <ArrowLeft className="size-4" />
                Go Back
              </Button>
            )}
          </div>
        </div>
      </div>
    </FocusContext.Provider>
  )
}
