import { useRef } from 'react'
import { cn } from 'cn'

export interface PinCodeInputProps {
  value: string
  onChange: (next: string) => void
  inputRef?: React.RefObject<HTMLInputElement | null>
  disabled?: boolean
  className?: string
  placeholder?: string
  onComplete?: (pin: string) => void
  onEnter?: () => void
}

/**
 * 4-character numeric PIN field rendered as four segmented character cells
 * backed by a single accessible masked input.
 */
export function PinCodeInput({
  value,
  onChange,
  inputRef,
  disabled = false,
  className,
  onComplete,
  onEnter,
}: PinCodeInputProps) {
  const internalRef = useRef<HTMLInputElement>(null)
  const resolvedRef = inputRef ?? internalRef
  const digits = value.replace(/\D/g, '').slice(0, 4)

  return (
    <div
      onClick={() => resolvedRef.current?.focus()}
      className={cn(
        'relative flex items-center justify-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-950/80 px-3 py-2 cursor-text focus-within:border-white focus-within:ring-2 focus-within:ring-white/30',
        disabled && 'opacity-50 pointer-events-none',
        className
      )}
    >
      <input
        ref={resolvedRef}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        disabled={disabled}
        value={digits}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, '').slice(0, 4)
          onChange(next)
          if (next.length === 4) {
            onComplete?.(next)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            onEnter?.()
          }
        }}
        aria-label="4-digit PIN"
        className="absolute inset-0 h-full w-full opacity-0 cursor-text"
      />
      {[0, 1, 2, 3].map((idx) => {
        const filled = idx < digits.length
        const active = idx === digits.length
        return (
          <div
            key={idx}
            aria-hidden="true"
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded-md border text-base font-bold transition-all',
              filled
                ? 'border-white/70 bg-white/10 text-white'
                : active
                  ? 'border-white/40 bg-zinc-900 text-zinc-400'
                  : 'border-zinc-800 bg-zinc-900/50 text-zinc-600'
            )}
          >
            {filled ? '•' : ''}
          </div>
        )
      })}
    </div>
  )
}
