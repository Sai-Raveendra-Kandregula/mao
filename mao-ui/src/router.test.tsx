import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { queryClient, router } from './router'

describe('router', () => {
  it('configures queryClient defaults and DefaultErrorComponent', () => {
    expect(queryClient.getDefaultOptions().queries?.staleTime).toBe(10 * 60 * 1000)

    const ErrComp = router.options.defaultErrorComponent as any
    expect(ErrComp).toBeTypeOf('function')

    const reset = vi.fn()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined)
    render(<ErrComp error={new Error('Route boom')} reset={reset} />)

    expect(screen.getByText('Something went wrong')).toBeInTheDocument()
    expect(screen.getByText('Route boom')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /retry/i }))
    expect(invalidateSpy).toHaveBeenCalled()
    expect(reset).toHaveBeenCalledTimes(1)

    // Back with history.length <= 1 navigates to '/'
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(undefined as any)
    Object.defineProperty(window.history, 'length', { value: 1, configurable: true })
    fireEvent.click(screen.getByRole('button', { name: /go back/i }))
    expect(navSpy).toHaveBeenCalledWith({ to: '/' })

    // Back with history.length > 1 calls window.history.back()
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    Object.defineProperty(window.history, 'length', { value: 3, configurable: true })
    fireEvent.click(screen.getByRole('button', { name: /go back/i }))
    expect(backSpy).toHaveBeenCalledTimes(1)
  })
})
