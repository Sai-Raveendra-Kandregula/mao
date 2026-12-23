import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { OverlayContainer } from './overlay-container'

describe('OverlayContainer', () => {
  it('renders title, description, back button, and handles click & mao:close-dialog', () => {
    const onClose = vi.fn()

    render(
      <OverlayContainer
        focusKey="TEST_OVERLAY"
        title="Collection"
        description="Movies in series"
        onClose={onClose}
      >
        <div>Body Content</div>
      </OverlayContainer>
    )

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('Collection')).toBeInTheDocument()
    expect(screen.getByText('Movies in series')).toBeInTheDocument()
    expect(screen.getByText('Body Content')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button'))
    expect(onClose).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new CustomEvent('mao:close-dialog'))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('ignores mao:close-dialog when isDialogActive is false and hides back button when showBackButton is false', () => {
    const onClose = vi.fn()

    render(
      <OverlayContainer
        focusKey="INACTIVE_OVERLAY"
        showBackButton={false}
        isDialogActive={false}
        onClose={onClose}
      >
        <span>Content</span>
      </OverlayContainer>
    )

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()

    window.dispatchEvent(new CustomEvent('mao:close-dialog'))
    expect(onClose).not.toHaveBeenCalled()
  })
})
