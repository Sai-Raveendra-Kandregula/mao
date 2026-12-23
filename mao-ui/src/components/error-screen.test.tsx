import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { ErrorScreen, extractErrorMessage } from './error-screen'

const focusableHandlers = new Map<string, any>()
vi.mock('#lib/spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/spatial-navigation')>()
  return {
    ...actual,
    useFocusable: (opts: any) => {
      focusableHandlers.set(opts.focusKey, opts)
      return actual.useFocusable(opts)
    },
  }
})

describe('extractErrorMessage', () => {
  it('returns fallback for nullish error', () => {
    expect(extractErrorMessage(null, 'Custom fallback')).toEqual({ message: 'Custom fallback' })
  })

  it('extracts server error message, details, and HTTP status', () => {
    expect(
      extractErrorMessage({
        status: 502,
        data: { error: 'Stream failed', details: 'ffmpeg exited 1' },
      })
    ).toEqual({
      message: 'Stream failed',
      details: 'HTTP 502: ffmpeg exited 1',
    })
  })

  it('falls back to Error.message and status only when details are missing', () => {
    expect(extractErrorMessage(Object.assign(new Error('Network down'), { status: 503 }))).toEqual({
      message: 'Network down',
      details: 'HTTP 503',
    })
  })
})

describe('ErrorScreen', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders title, message, details, and triggers retry/secondary/back callbacks', () => {
    vi.useFakeTimers()
    const onRetry = vi.fn()
    const onSecondary = vi.fn()
    const onBack = vi.fn()

    const { rerender } = render(
      <ErrorScreen
        title="Playback Error"
        message="Unable to decode stream"
        details="HTTP 415"
        onRetry={onRetry}
        onSecondary={onSecondary}
        secondaryLabel="Switch Version"
        onBack={onBack}
      />
    )

    act(() => {
      vi.advanceTimersByTime(60)
    })
    expect(screen.getByText('Playback Error')).toBeInTheDocument()
    expect(screen.getByText('Unable to decode stream')).toBeInTheDocument()
    expect(screen.getByText('HTTP 415')).toBeInTheDocument()

    // Trigger spatial navigation onEnterPress for each button
    act(() => {
      focusableHandlers.get('ERROR_ACTION_RETRY')?.onEnterPress?.()
      focusableHandlers.get('ERROR_ACTION_SECONDARY')?.onEnterPress?.()
      focusableHandlers.get('ERROR_ACTION_BACK')?.onEnterPress?.()
    })

    fireEvent.click(screen.getByRole('button', { name: /retry/i }))
    fireEvent.click(screen.getByRole('button', { name: /switch version/i }))
    fireEvent.click(screen.getByRole('button', { name: /go back/i }))

    expect(onRetry).toHaveBeenCalledTimes(2)
    expect(onSecondary).toHaveBeenCalledTimes(2)
    expect(onBack).toHaveBeenCalledTimes(2)

    // Back-only focus timer branch
    rerender(<ErrorScreen message="Only back" onBack={onBack} isFullScreen={false} />)
    act(() => {
      vi.advanceTimersByTime(60)
    })
  })
})
