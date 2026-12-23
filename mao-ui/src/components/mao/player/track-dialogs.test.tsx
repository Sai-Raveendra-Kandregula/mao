import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { AudioTrackDialog, SubtitleTrackDialog, VersionDialog } from './track-dialogs'

describe('track-dialogs', () => {
  const containerRef = { current: null }

  it('AudioTrackDialog renders audio tracks, supports keyboard navigation, and selects track', () => {
    const onSelect = vi.fn()
    const onOpenChange = vi.fn()

    render(
      <AudioTrackDialog
        open={true}
        onOpenChange={onOpenChange}
        containerRef={containerRef}
        audioTracks={[
          { id: 1, language: 'en', codec: 'AC3', channels: '5.1' } as any,
          { id: 2, language: 'ja', codec: 'AAC', channels: '2.0' } as any,
        ]}
        selectedAudioTrackId={1}
        onSelect={onSelect}
      />
    )

    expect(screen.getByText('Audio Tracks')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 })
    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    fireEvent.keyDown(window, { key: 'Enter', keyCode: 13 })

    expect(onSelect).toHaveBeenCalledWith(2)
    fireEvent.click(screen.getByText(/English AC3 5\.1/i))
    expect(onSelect).toHaveBeenCalledWith(1)
  })

  it('SubtitleTrackDialog renders Off option and subtitle tracks and closes on Escape', () => {
    const onSelect = vi.fn()
    const onOpenChange = vi.fn()

    render(
      <SubtitleTrackDialog
        open={true}
        onOpenChange={onOpenChange}
        containerRef={containerRef}
        subtitleTracks={[{ id: 11, language: 'en', format: 'srt', is_forced: false } as any]}
        selectedSubTrackId={11}
        onSelect={onSelect}
      />
    )

    fireEvent.click(screen.getByText('Off'))
    expect(onSelect).toHaveBeenCalledWith(undefined)

    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 })
    fireEvent.keyDown(window, { key: 'Enter', keyCode: 13 })
    fireEvent.keyDown(window, { key: 'Escape', keyCode: 27 })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('VersionDialog renders media file versions and selects chosen file', () => {
    const onSelect = vi.fn()
    const onOpenChange = vi.fn()

    render(
      <VersionDialog
        open={true}
        onOpenChange={onOpenChange}
        containerRef={containerRef}
        mediaFiles={[
          { id: 101, label: '4K HDR', file_name: 'movie.4k.mkv', file_size: 4_000_000_000 } as any,
          { id: 102, file_name: 'movie.1080p.mkv', resolution_label: '1080p', file_size: 2_000_000_000 } as any,
        ]}
        selectedMediaId={101}
        onSelect={onSelect}
      />
    )

    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 })
    fireEvent.keyDown(window, { key: 'Enter', keyCode: 13 })
    fireEvent.keyDown(window, { key: 'Backspace', keyCode: 461 })
    fireEvent.click(screen.getByText(/movie\.1080p\.mkv/i))
    expect(onSelect).toHaveBeenCalledWith(102)
  })
})
