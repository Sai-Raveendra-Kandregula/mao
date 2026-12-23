import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { PlayerChaptersCarousel } from './chapters-carousel'

const focusableHandlers = new Map<string, any>()
vi.mock('#components/mao/perf-components/CSSCarousel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#components/mao/perf-components/CSSCarousel')>()
  return {
    ...actual,
    useMaoCarouselItem: () => null,
  }
})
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

describe('PlayerChaptersCarousel', () => {
  const chapters = [
    { index: 1, title: 'Opening', start_seconds: 0, end_seconds: 120, thumbnail_url: '/thumb/1.jpg' },
    { index: 2, title: 'Docking', start_seconds: 120, end_seconds: 300 },
  ]

  it('renders chapter cards, handles spatial focus, arrow keys, enter, and click', () => {
    const onSelectChapter = vi.fn()
    const onFocusChapter = vi.fn()
    const onFocusDown = vi.fn()

    render(
      <PlayerChaptersCarousel
        chapters={chapters}
        currentChapter={chapters[0]}
        focusedChapterIndex={2}
        focusedChapterRange={{ chapter: chapters[1], startSeconds: 120, endSeconds: 300 }}
        onFocusChapter={onFocusChapter}
        onSelectChapter={onSelectChapter}
        onFocusDown={onFocusDown}
      />
    )

    expect(screen.getByText('Chapters (2)')).toBeInTheDocument()
    expect(screen.getByText(/Docking • 00:02:00 – 00:05:00/)).toBeInTheDocument()
    expect(screen.getByText('Current')).toBeInTheDocument()
    expect(screen.getByAltText('Opening')).toHaveAttribute('src', '/thumb/1.jpg')
    expect(screen.getByText('No Thumbnail')).toBeInTheDocument()

    act(() => {
      focusableHandlers.get('PLAYER_CHAPTER_1')?.onFocus?.()
      focusableHandlers.get('PLAYER_CHAPTER_1')?.onEnterPress?.()
      focusableHandlers.get('PLAYER_CHAPTER_1')?.onArrowPress?.('up')
      focusableHandlers.get('PLAYER_CHAPTER_1')?.onArrowPress?.('right')
      focusableHandlers.get('PLAYER_CHAPTER_1')?.onArrowPress?.('down')
    })

    expect(onFocusChapter).toHaveBeenCalledWith(1)
    expect(onSelectChapter).toHaveBeenCalledWith(0)

    fireEvent.click(screen.getByText('Docking'))
    expect(onSelectChapter).toHaveBeenCalledWith(120)
  })
})
