import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { CreditsPrompt } from './credits-prompt'

describe('CreditsPrompt', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not render when closed and auto-triggers onOpenRecommendations after 8s countdown', () => {
    const onOpenRecommendations = vi.fn()
    const onWatchCredits = vi.fn()

    const { rerender } = render(
      <CreditsPrompt
        open={false}
        onOpenRecommendations={onOpenRecommendations}
        onWatchCredits={onWatchCredits}
      />
    )
    expect(screen.queryByText(/skip credits/i)).not.toBeInTheDocument()

    rerender(
      <CreditsPrompt
        open={true}
        controlsVisible={true}
        onOpenRecommendations={onOpenRecommendations}
        onWatchCredits={onWatchCredits}
      />
    )
    expect(screen.getByText('Skip Credits (8s)')).toBeInTheDocument()

    for (let i = 0; i < 8; i++) {
      act(() => {
        vi.advanceTimersByTime(1000)
      })
    }
    expect(onOpenRecommendations).toHaveBeenCalledTimes(1)
  })

  it('stops countdown on pointer move and invokes onWatchCredits on click', () => {
    const onOpenRecommendations = vi.fn()
    const onWatchCredits = vi.fn()

    const { container } = render(
      <CreditsPrompt
        open={true}
        onOpenRecommendations={onOpenRecommendations}
        onWatchCredits={onWatchCredits}
      />
    )

    const wrapper = container.querySelector('[data-credits-prompt="true"]')!
    fireEvent.pointerMove(wrapper)

    expect(screen.getByText('Skip Credits')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(10000)
    })
    expect(onOpenRecommendations).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /watch credits/i }))
    expect(onWatchCredits).toHaveBeenCalledTimes(1)
  })
})
