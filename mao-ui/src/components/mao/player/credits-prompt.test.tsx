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

  it('shows Skip Intro and Dismiss without countdown in intro mode', () => {
    const onOpenRecommendations = vi.fn()
    const onWatchCredits = vi.fn()

    render(
      <CreditsPrompt
        open={true}
        mode="intro"
        onOpenRecommendations={onOpenRecommendations}
        onWatchCredits={onWatchCredits}
      />
    )

    expect(screen.getByText('Skip Intro')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /dismiss/i })).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(10000)
    })
    expect(onOpenRecommendations).not.toHaveBeenCalled()
  })

  it('does not flash Skip Credits while closing from intro mode', () => {
    const onOpenRecommendations = vi.fn()
    const onWatchCredits = vi.fn()

    const { rerender } = render(
      <CreditsPrompt
        open={true}
        mode="intro"
        onOpenRecommendations={onOpenRecommendations}
        onWatchCredits={onWatchCredits}
      />
    )

    expect(screen.getByText('Skip Intro')).toBeInTheDocument()

    // Parent passes mode={activeSkipMode ?? 'credits'} when closing intro prompt.
    rerender(
      <CreditsPrompt
        open={false}
        mode="credits"
        onOpenRecommendations={onOpenRecommendations}
        onWatchCredits={onWatchCredits}
      />
    )

    // During exit animation, must not flash credits labels.
    expect(screen.queryByText(/skip credits/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/watch credits/i)).not.toBeInTheDocument()
  })

  it('applies tabular-nums on credits countdown text', () => {
    render(
      <CreditsPrompt
        open={true}
        mode="credits"
        onOpenRecommendations={vi.fn()}
        onWatchCredits={vi.fn()}
      />
    )

    expect(screen.getByText('Skip Credits (8s)')).toHaveClass('tabular-nums')
  })

  it('resets countdown cleanly when switching from intro to credits while open', () => {
    const onOpenRecommendations = vi.fn()
    const onWatchCredits = vi.fn()

    const { rerender } = render(
      <CreditsPrompt
        open={true}
        mode="intro"
        onOpenRecommendations={onOpenRecommendations}
        onWatchCredits={onWatchCredits}
      />
    )

    expect(screen.getByText('Skip Intro')).toBeInTheDocument()

    rerender(
      <CreditsPrompt
        open={true}
        mode="credits"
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

  it('does not reset countdown when parent re-renders with new callback references', () => {
    const firstCb = vi.fn()
    const latestCb = vi.fn()
    const onWatchCredits = vi.fn()

    const { rerender } = render(
      <CreditsPrompt
        open={true}
        mode="credits"
        onOpenRecommendations={() => firstCb()}
        onWatchCredits={onWatchCredits}
      />
    )

    // Simulate parent re-rendering every 250ms (e.g. video timeupdate) with new inline callbacks
    for (let i = 0; i < 3; i++) {
      act(() => {
        vi.advanceTimersByTime(250)
      })
      rerender(
        <CreditsPrompt
          open={true}
          mode="credits"
          onOpenRecommendations={() => latestCb()}
          onWatchCredits={onWatchCredits}
        />
      )
    }

    act(() => {
      vi.advanceTimersByTime(250)
    })
    // Full 1000ms elapsed -> must have decremented to 7s
    expect(screen.getByText('Skip Credits (7s)')).toBeInTheDocument()

    // Remaining 7 seconds with frequent rerenders
    for (let s = 0; s < 7; s++) {
      for (let t = 0; t < 4; t++) {
        act(() => {
          vi.advanceTimersByTime(250)
        })
        rerender(
          <CreditsPrompt
            open={true}
            mode="credits"
            onOpenRecommendations={() => latestCb()}
            onWatchCredits={onWatchCredits}
          />
        )
      }
    }

    expect(firstCb).not.toHaveBeenCalled()
    expect(latestCb).toHaveBeenCalledTimes(1)
  })
})
