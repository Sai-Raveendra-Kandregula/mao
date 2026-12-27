import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { OverlayContainer } from './overlay-container'

describe('OverlayContainer', () => {
  it('renders title, description, back button, and handles click & Escape/Back key', () => {
    const onClose = vi.fn()

    const { container } = render(
      <OverlayContainer
        focusKey="TEST_OVERLAY"
        title="Collection"
        description="Movies in series"
        onClose={onClose}
      >
        <div>Body Content</div>
      </OverlayContainer>
    )

    const root = container.firstChild as HTMLElement
    expect(root).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText('Collection')).toBeInTheDocument()
    expect(screen.getByText('Movies in series')).toBeInTheDocument()
    expect(screen.getByText('Body Content')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button'))
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(root, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('omits aria-modal when isDialogActive is false and hides back button when showBackButton is false', () => {
    const onClose = vi.fn()

    const { container } = render(
      <OverlayContainer
        focusKey="INACTIVE_OVERLAY"
        showBackButton={false}
        isDialogActive={false}
        onClose={onClose}
      >
        <span>Content</span>
      </OverlayContainer>
    )

    expect(container.firstChild).not.toHaveAttribute('aria-modal')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
