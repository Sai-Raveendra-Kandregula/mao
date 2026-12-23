import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { PlayerControlsOverlay } from './player-controls-overlay'

vi.mock('./track-dialogs', () => ({
  AudioTrackDialog: ({ open, onSelect, onOpenChange }: any) =>
    open ? (
      <div data-testid="audio-dialog">
        <button type="button" onClick={() => onSelect(10)}>PickAudio10</button>
        <button type="button" onClick={() => onOpenChange(false)}>CloseAudio</button>
      </div>
    ) : null,
  SubtitleTrackDialog: ({ open, onSelect, onOpenChange }: any) =>
    open ? (
      <div data-testid="sub-dialog">
        <button type="button" onClick={() => onSelect(20)}>PickSub20</button>
        <button type="button" onClick={() => onOpenChange(false)}>CloseSub</button>
      </div>
    ) : null,
  VersionDialog: ({ open, onSelect, onOpenChange }: any) =>
    open ? (
      <div data-testid="ver-dialog">
        <button type="button" onClick={() => onSelect(2)}>PickVer2</button>
        <button type="button" onClick={() => onOpenChange(false)}>CloseVer</button>
      </div>
    ) : null,
}))

vi.mock('#components/ui/slider', () => ({
  Slider: ({ thumbContent, onValueChange, onValueCommitted }: any) => (
    <div data-testid="mock-slider">
      {thumbContent}
      <button type="button" onClick={() => onValueChange?.([305], { reason: 'drag' })}>SlideChange</button>
      <button type="button" onClick={() => onValueCommitted?.([305])}>SlideCommit</button>
    </div>
  ),
}))

vi.mock('./chapters-carousel', () => ({
  PlayerChaptersCarousel: () => <div data-testid="chapters-carousel" />,
}))

describe('PlayerControlsOverlay', () => {
  function makeProps(overrides: Partial<Parameters<typeof PlayerControlsOverlay>[0]> = {}) {
    return {
      showOverlay: true,
      playerFocusKey: 'PLAYER_CONTROLS',
      playerFocusRef: { current: null },
      containerRef: { current: null },
      videoRef: { current: null },
      title: 'Interstellar',
      releaseDate: '2014-11-05',
      streamTags: [
        { key: 'res', label: '4K', accent: true },
        { key: 'audio', label: 'EAC3 5.1', dimmed: false },
      ],
      showTopRightBuffering: false,
      isPlaying: true,
      isSeeking: false,
      seekValue: 0,
      currentMovieTime: 120,
      effectiveDuration: 3600,
      isMuted: false,
      isFullscreen: false,
      chapters: [{ index: 0, title: 'Prologue', start_seconds: 0, end_seconds: 300 }],
      currentChapter: { index: 0, title: 'Prologue', start_seconds: 0, end_seconds: 300 },
      seekDisplayChapter: null,
      chaptersCarouselOpen: false,
      focusedChapterIndex: null,
      focusedChapterRange: null,
      mediaFiles: [
        { id: 1, label: '4K Remux', resolution_label: '4K', audio_codec: [], subtitle_tracks: [] } as any,
        { id: 2, label: '1080p', resolution_label: '1080p', audio_codec: [], subtitle_tracks: [] } as any,
      ],
      activeMediaFile: {
        id: 1,
        label: '4K Remux',
        audio_codec: [{ id: 10, language: 'en', codec: 'EAC3', channels: '5.1' }],
        subtitle_tracks: [{ id: 20, language: 'en', format: 'srt' }],
      } as any,
      selectedMediaId: 1,
      selectedAudio: { id: 10, language: 'en', codec: 'EAC3', channels: '5.1' } as any,
      selectedAudioTrackId: 10,
      isAudioTranscoding: true,
      transcodedAudioLabel: 'AAC 2.0',
      selectedSubtitle: { id: 20, language: 'en', format: 'srt' } as any,
      activeForcedSubtitle: undefined,
      selectedSubTrackId: 20,
      audioDialogOpen: false,
      subtitleDialogOpen: false,
      versionDialogOpen: false,
      isSeekingRef: { current: false },
      isPlayingRef: { current: true },
      wasPlayingBeforeSeekRef: { current: false },
      seekValueRef: { current: 0 },
      backFocusRef: { current: null },
      backButtonRef: { current: null },
      backFocused: false,
      playFocusRef: { current: null },
      playButtonRef: { current: null },
      playFocused: false,
      muteFocusRef: { current: null },
      muteButtonRef: { current: null },
      muteFocused: false,
      versionFocusRef: { current: null },
      versionButtonRef: { current: null },
      versionFocused: false,
      audioFocusRef: { current: null },
      audioButtonRef: { current: null },
      audioFocused: false,
      subFocusRef: { current: null },
      subButtonRef: { current: null },
      subFocused: false,
      chaptersFocusRef: { current: null },
      chaptersButtonRef: { current: null },
      chaptersFocused: false,
      fullscreenFocusRef: { current: null },
      fullscreenButtonRef: { current: null },
      fullscreenFocused: false,
      onBack: vi.fn(),
      onTogglePlay: vi.fn(),
      onToggleMute: vi.fn(),
      onToggleFullscreen: vi.fn(),
      onSeekTo: vi.fn(),
      setIsSeeking: vi.fn(),
      setSeekValue: vi.fn(),
      setFocusedChapterIndex: vi.fn(),
      onSelectChapter: vi.fn(),
      onOpenChaptersCarousel: vi.fn(),
      onCloseChaptersCarousel: vi.fn(),
      setAudioDialogOpen: vi.fn(),
      setSubtitleDialogOpen: vi.fn(),
      setVersionDialogOpen: vi.fn(),
      onSelectAudio: vi.fn(),
      onSelectSubtitle: vi.fn(),
      onSelectMediaFile: vi.fn(),
      ...overrides,
    }
  }

  it('renders title, tags, formatted time, track buttons, and triggers control callbacks', () => {
    const props = makeProps()
    render(<PlayerControlsOverlay {...props} />)

    expect(screen.getByText('Interstellar')).toBeInTheDocument()
    expect(screen.getByText('2014')).toBeInTheDocument()
    expect(screen.getByText('4K')).toBeInTheDocument()
    expect(screen.getByText('00:02:00 / 01:00:00')).toBeInTheDocument()
    expect(screen.getByText('→ AAC 2.0')).toBeInTheDocument()

    fireEvent.click(screen.getByTitle('Pause (Space)'))
    fireEvent.click(screen.getByTitle('Mute (m)'))
    fireEvent.click(screen.getByTitle('Fullscreen (f)'))
    fireEvent.click(screen.getByText(/Version: 4K Remux/i))
    fireEvent.click(screen.getByText(/Audio:/i))
    fireEvent.click(screen.getByText(/Subtitles:/i))
    fireEvent.click(screen.getByText(/Chapter: Prologue/i))

    expect(props.onTogglePlay).toHaveBeenCalledTimes(1)
    expect(props.onToggleMute).toHaveBeenCalledTimes(1)
    expect(props.onToggleFullscreen).toHaveBeenCalledTimes(1)
    expect(props.setVersionDialogOpen).toHaveBeenCalledWith(true)
    expect(props.setAudioDialogOpen).toHaveBeenCalledWith(true)
    expect(props.setSubtitleDialogOpen).toHaveBeenCalledWith(true)
    expect(props.onOpenChaptersCarousel).toHaveBeenCalledTimes(1)
  })

  it('renders paused/muted/fullscreen/seeking states and chapters carousel open state', () => {
    const props = makeProps({
      isPlaying: false,
      isMuted: true,
      isFullscreen: true,
      isSeeking: true,
      seekValue: 600,
      seekDisplayChapter: { index: 1, title: 'Spaceflight', start_seconds: 300, end_seconds: 900 },
      chaptersCarouselOpen: true,
      focusedChapterRange: {
        chapter: { index: 1, title: 'Spaceflight', start_seconds: 300, end_seconds: 900 },
        startSeconds: 300,
        endSeconds: 900,
        leftPct: 10,
        widthPct: 20,
      },
      isAudioTranscoding: false,
      selectedSubtitle: undefined,
      activeForcedSubtitle: { id: 30, language: 'en', format: 'srt', is_forced: true } as any,
      audioDialogOpen: true,
      subtitleDialogOpen: true,
      versionDialogOpen: true,
      chapters: [
        { index: 0, title: 'Prologue', start_seconds: 0, end_seconds: 300 },
        { index: 1, title: 'Spaceflight', start_seconds: 300, end_seconds: 900 },
      ],
      showTopRightBuffering: true,
    })

    render(<PlayerControlsOverlay {...props} />)
    expect(screen.getByTestId('chapters-carousel')).toBeInTheDocument()
    expect(screen.getByText('Spaceflight')).toBeInTheDocument()
    expect(screen.getByText('00:10:00 / 01:00:00')).toBeInTheDocument()
    expect(screen.getByText(/Off \(Forced\)/i)).toBeInTheDocument()

    fireEvent.click(screen.getByText(/Chapter: Prologue/i))
    expect(props.onCloseChaptersCarousel).toHaveBeenCalledWith(true)

    fireEvent.click(screen.getByText('SlideChange'))
    expect(props.setIsSeeking).toHaveBeenCalledWith(true)
    fireEvent.click(screen.getByText('SlideCommit'))
    expect(props.onSeekTo).toHaveBeenCalledWith(310)

    fireEvent.click(screen.getByText('PickAudio10'))
    fireEvent.click(screen.getByText('CloseAudio'))
    fireEvent.click(screen.getByText('PickSub20'))
    fireEvent.click(screen.getByText('CloseSub'))
    fireEvent.click(screen.getByText('PickVer2'))
    fireEvent.click(screen.getByText('CloseVer'))
    expect(props.onSelectAudio).toHaveBeenCalledWith(10)
    expect(props.onSelectSubtitle).toHaveBeenCalledWith(20)
    expect(props.onSelectMediaFile).toHaveBeenCalledWith(2)
  })
})
