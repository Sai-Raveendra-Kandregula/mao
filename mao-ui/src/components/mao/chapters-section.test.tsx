import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { ChaptersSection } from './chapters-section'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
  }
})

describe('ChaptersSection', () => {
  it('returns null when empty and navigates to /play with start_at when chapter is clicked', () => {
    navigateMock.mockReset()
    const { container, rerender } = render(
      <ChaptersSection chapters={[]} titleId={10} />
    )
    expect(container.firstChild).toBeNull()

    rerender(
      <ChaptersSection
        titleId={10}
        mediaFileId={5}
        chapters={[
          { index: 1, title: 'Intro', start_seconds: 0, end_seconds: 90, thumbnail_url: '/c/1.jpg' },
          { index: 2, title: 'Climax', start_seconds: 1800, end_seconds: 2400 },
        ]}
      />
    )

    expect(screen.getByText('Chapters')).toBeInTheDocument()
    expect(screen.getByAltText('Intro')).toHaveAttribute('src', '/c/1.jpg')
    expect(screen.getByText('00:30:00')).toBeInTheDocument()

    fireEvent.click(screen.getByText(/Climax/))
    expect(sessionStorage.getItem('PLAY_MEDIA_ID')).toBe('5')
    expect(sessionStorage.getItem('PLAY_START_AT')).toBe('1800')
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/play',
      search: {
        title_id: 10,
      },
    })
  })
})
