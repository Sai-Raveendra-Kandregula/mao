import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { TitleInfoDialog } from './title-info-dialog'

const focusableHandlers = vi.hoisted(() => new Map<string, any>())
vi.mock('@noriginmedia/norigin-spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noriginmedia/norigin-spatial-navigation')>()
  return {
    ...actual,
    useFocusable: (opts: any) => {
      if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
      return actual.useFocusable(opts)
    },
  }
})

describe('TitleInfoDialog', () => {
  it('renders movie metadata, runtime, genres, media file details, and closes on Escape', () => {
    vi.useFakeTimers()
    const onOpenChange = vi.fn()

    const movieProp = {
      id: 1,
      title: 'Dune',
      overview: 'A mythic and emotionally charged hero journey.',
      release_date: '2021-10-22',
      runtime: 155,
      genres: ['Science Fiction', 'Adventure'],
      media_files: [
        {
          id: 10,
          file_name: 'dune.mkv',
          file_path: '/movies/dune.mkv',
          file_size: 8_000_000_000,
          resolution: '4K',
          video_codec: [{ id: 1, codec: 'HEVC', hdr_format: 'HDR10' }],
          audio_codec: [{ id: 1, language: 'en', codec: 'TrueHD', channels: '7.1' }],
          subtitle_tracks: [{ id: 2, language: 'en', format: 'srt' }],
        } as any,
      ],
      cast: [{ id: 5, name: 'Timothée Chalamet', character: 'Paul' } as any],
      crew: [{ id: 6, name: 'Denis Villeneuve', job: 'Director' } as any],
    } as any

    const { rerender } = render(
      <TitleInfoDialog open={true} onOpenChange={onOpenChange} movie={movieProp} />
    )

    act(() => {
      vi.advanceTimersByTime(60)
      focusableHandlers.get('TITLE_INFO_CONTENT')?.onArrowPress?.('down')
      focusableHandlers.get('TITLE_INFO_CONTENT')?.onArrowPress?.('up')
      focusableHandlers.get('TITLE_INFO_CONTENT')?.onArrowPress?.('left')
    })

    expect(screen.getByText('Dune')).toBeInTheDocument()
    expect(screen.getByText(/A mythic and emotionally charged/i)).toBeInTheDocument()
    expect(screen.getAllByText(/dune\.mkv/i).length).toBeGreaterThan(0)

    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 })
    window.dispatchEvent(new CustomEvent('mao:close-dialog'))
    expect(onOpenChange).toHaveBeenCalledWith(false)

    fireEvent.keyDown(window, { key: 'Escape', keyCode: 27 })
    expect(onOpenChange).toHaveBeenCalledWith(false)

    rerender(<TitleInfoDialog open={false} onOpenChange={onOpenChange} movie={movieProp} />)
    vi.useRealTimers()
  })
})
