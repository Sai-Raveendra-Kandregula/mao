import type { Dispatch, MutableRefObject, ReactNode, RefObject, SetStateAction } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, Loader2, Maximize, Minimize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { Button } from '#components/ui/button'
import { Slider } from '#components/ui/slider'
import { FocusContext } from '#lib/spatial-navigation'
import { isWebOS } from '#lib/platform'
import { cn } from 'cn'
import { formatAudioTrackLabel, formatSubtitleTrackLabel, formatTime } from '#lib/player-formatting'
import { AudioTrackDialog, SubtitleTrackDialog, VersionDialog } from './track-dialogs'
import { PlayerChaptersCarousel } from './chapters-carousel'
import type { AudioTrackInfo } from '../../../api/generated/types/AudioTrackInfo'
import type { ChapterInfo } from '../../../api/generated/types/ChapterInfo'
import type { MediaFileItem } from '../../../api/generated/types/MediaFileItem'
import type { SubtitleTrackInfo } from '../../../api/generated/types/SubtitleTrackInfo'

export interface StreamTag {
  key: string
  label: string
  accent?: boolean
  dimmed?: boolean
}

export interface PlayerControlsOverlayProps {
  showOverlay: boolean
  middleContent?: ReactNode
  playerFocusKey: string
  playerFocusRef: RefObject<any>
  containerRef: RefObject<HTMLDivElement | null>
  videoRef: RefObject<HTMLVideoElement | null>
  title?: string
  description?: string
  releaseDate?: string
  streamTags: StreamTag[]
  showTopRightBuffering: boolean
  isPlaying: boolean
  isSeeking: boolean
  seekValue: number
  currentMovieTime: number
  effectiveDuration: number
  isMuted: boolean
  isFullscreen: boolean
  chapters: ChapterInfo[]
  currentChapter: ChapterInfo | null
  seekDisplayChapter: ChapterInfo | null
  chaptersCarouselOpen: boolean
  focusedChapterIndex: number | null
  focusedChapterRange: {
    chapter: ChapterInfo
    startSeconds: number
    endSeconds: number
    leftPct: number
    widthPct: number
  } | null
  mediaFiles: MediaFileItem[]
  activeMediaFile?: MediaFileItem
  selectedMediaId?: number
  selectedAudio?: AudioTrackInfo
  selectedAudioTrackId?: number
  isAudioTranscoding: boolean
  transcodedAudioLabel?: string
  selectedSubtitle?: SubtitleTrackInfo
  activeForcedSubtitle?: SubtitleTrackInfo
  selectedSubTrackId?: number
  audioDialogOpen: boolean
  subtitleDialogOpen: boolean
  versionDialogOpen: boolean
  isSeekingRef: MutableRefObject<boolean>
  isPlayingRef: MutableRefObject<boolean>
  wasPlayingBeforeSeekRef: MutableRefObject<boolean>
  seekValueRef: MutableRefObject<number>
  backFocusRef: MutableRefObject<HTMLButtonElement | null>
  backButtonRef: MutableRefObject<HTMLButtonElement | null>
  backFocused: boolean
  playFocusRef: MutableRefObject<HTMLButtonElement | null>
  playButtonRef: MutableRefObject<HTMLButtonElement | null>
  playFocused: boolean
  muteFocusRef: MutableRefObject<HTMLButtonElement | null>
  muteButtonRef: MutableRefObject<HTMLButtonElement | null>
  muteFocused: boolean
  versionFocusRef: MutableRefObject<HTMLButtonElement | null>
  versionButtonRef: MutableRefObject<HTMLButtonElement | null>
  versionFocused: boolean
  audioFocusRef: MutableRefObject<HTMLButtonElement | null>
  audioButtonRef: MutableRefObject<HTMLButtonElement | null>
  audioFocused: boolean
  subFocusRef: MutableRefObject<HTMLButtonElement | null>
  subButtonRef: MutableRefObject<HTMLButtonElement | null>
  subFocused: boolean
  chaptersFocusRef: MutableRefObject<HTMLButtonElement | null>
  chaptersButtonRef: MutableRefObject<HTMLButtonElement | null>
  chaptersFocused: boolean
  fullscreenFocusRef: MutableRefObject<HTMLButtonElement | null>
  fullscreenButtonRef: MutableRefObject<HTMLButtonElement | null>
  fullscreenFocused: boolean
  onBack: () => void
  onTogglePlay: () => void
  onToggleMute: () => void
  onToggleFullscreen: () => void
  onSeekTo: (targetSeconds: number) => void
  setIsSeeking: Dispatch<SetStateAction<boolean>>
  setSeekValue: Dispatch<SetStateAction<number>>
  setFocusedChapterIndex: Dispatch<SetStateAction<number | null>>
  onSelectChapter: (startSeconds: number) => void
  onOpenChaptersCarousel: () => void
  onCloseChaptersCarousel: (restoreFocus?: boolean) => void
  setAudioDialogOpen: Dispatch<SetStateAction<boolean>>
  setSubtitleDialogOpen: Dispatch<SetStateAction<boolean>>
  setVersionDialogOpen: Dispatch<SetStateAction<boolean>>
  onSelectAudio: (trackId: number) => void | Promise<void>
  onSelectSubtitle: (trackId?: number) => void
  onSelectMediaFile: (fileId: number) => void | Promise<void>
}

export function PlayerControlsOverlay({
  showOverlay,
  middleContent,
  playerFocusKey,
  playerFocusRef,
  containerRef,
  videoRef,
  title,
  description,
  releaseDate,
  streamTags,
  showTopRightBuffering,
  isPlaying,
  isSeeking,
  seekValue,
  currentMovieTime,
  effectiveDuration,
  isMuted,
  isFullscreen,
  chapters,
  currentChapter,
  seekDisplayChapter,
  chaptersCarouselOpen,
  focusedChapterIndex,
  focusedChapterRange,
  mediaFiles,
  activeMediaFile,
  selectedMediaId,
  selectedAudio,
  selectedAudioTrackId,
  isAudioTranscoding,
  transcodedAudioLabel,
  selectedSubtitle,
  activeForcedSubtitle,
  selectedSubTrackId,
  audioDialogOpen,
  subtitleDialogOpen,
  versionDialogOpen,
  isSeekingRef,
  isPlayingRef,
  wasPlayingBeforeSeekRef,
  seekValueRef,
  backFocusRef,
  backButtonRef,
  backFocused,
  playFocusRef,
  playButtonRef,
  playFocused,
  muteFocusRef,
  muteButtonRef,
  muteFocused,
  versionFocusRef,
  versionButtonRef,
  versionFocused,
  audioFocusRef,
  audioButtonRef,
  audioFocused,
  subFocusRef,
  subButtonRef,
  subFocused,
  chaptersFocusRef,
  chaptersButtonRef,
  chaptersFocused,
  fullscreenFocusRef,
  fullscreenButtonRef,
  fullscreenFocused,
  onBack,
  onTogglePlay,
  onToggleMute,
  onToggleFullscreen,
  onSeekTo,
  setIsSeeking,
  setSeekValue,
  setFocusedChapterIndex,
  onSelectChapter,
  onOpenChaptersCarousel,
  onCloseChaptersCarousel,
  setAudioDialogOpen,
  setSubtitleDialogOpen,
  setVersionDialogOpen,
  onSelectAudio,
  onSelectSubtitle,
  onSelectMediaFile,
}: PlayerControlsOverlayProps) {

  const appliedDescription = (description || releaseDate) ? `${description || ""} ${releaseDate ? new Date(releaseDate).getFullYear() : ""}`.trim() : undefined
  return (
    <div className="fixed inset-0 z-30 grid grid-rows-[auto_1fr_auto] gap-8 pointer-events-none">
      <FocusContext.Provider value={playerFocusKey}>
        <div ref={playerFocusRef} className="contents">
          {/* Top Row: Back button & metadata */}
          <div
            aria-hidden={!showOverlay}
            className={cn(
              'grid transition-[grid-template-rows,opacity,transform] duration-200 ease-out',
              showOverlay
                ? 'grid-rows-[1fr] opacity-100 translate-y-0 pointer-events-auto'
                : 'grid-rows-[0fr] opacity-0 -translate-y-4 pointer-events-none'
            )}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="w-full bg-linear-to-b from-black/80 via-black/45 to-transparent py-10 px-16">
                <div className="flex items-center justify-between gap-6">
                  <div className="flex items-center justify-start gap-4">
                    {!isWebOS() && (
                      <Button
                        ref={(el: HTMLButtonElement | null) => {
                          backFocusRef.current = el
                          backButtonRef.current = el
                        }}
                        type="button"
                        size="icon-lg"
                        variant="ghost"
                        onClick={onBack}
                        className={cn(
                          'cursor-pointer transition-all',
                          backFocused && 'ring-2 ring-white scale-110 bg-white/20 text-white'
                        )}
                      >
                        <ArrowLeft />
                      </Button>
                    )}
                    <div>
                      <h1 className="font-bold text-3xl">{title}</h1>
                      {appliedDescription && (
                        <p className="text-sm text-white/60">
                          {appliedDescription}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {streamTags.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        {streamTags.map((tag) => (
                          <span
                            key={tag.key}
                            className={cn(
                              'border text-xs px-2.5 py-0.5 rounded-sm font-semibold tracking-wide shadow-sm uppercase select-none',
                              tag.accent
                                ? 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                                : 'border-white/20 bg-black/60 text-white/90',
                              tag.dimmed && 'opacity-45'
                            )}
                          >
                            {tag.label}
                          </span>
                        ))}
                      </div>
                    )}

                    <AnimatePresence>
                      {showTopRightBuffering && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.8 }}
                          transition={{ duration: 0.15 }}
                          className="flex items-center justify-center pointer-events-none select-none"
                        >
                          <Loader2 className="size-6 animate-spin text-muted-foreground" />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Middle Row: Staging ground for user-selected subtitles and skip prompts */}
          <div className="relative min-h-0 pointer-events-none">
            {middleContent}
          </div>

          {/* Bottom Row: Player controls */}
          <div
            aria-hidden={!showOverlay}
            className={cn(
              'grid transition-[grid-template-rows,opacity,transform] duration-200 ease-out',
              showOverlay
                ? 'grid-rows-[1fr] opacity-100 translate-y-0 pointer-events-auto'
                : 'grid-rows-[0fr] opacity-0 translate-y-4 pointer-events-none'
            )}
          >
            <div className={cn('min-h-0', !showOverlay && 'overflow-hidden')}>
              <div
                className={cn(
                  'w-full bg-linear-to-t from-black/90 via-black/60 to-transparent grid grid-rows-[1fr_auto]',
                  chaptersCarouselOpen ? 'max-h-[65vh]' : ''
                )}
              >
                <div className="row-start-2 pt-0 pb-10 px-16 grid grid-rows-[1fr_auto] gap-6">
                  {chaptersCarouselOpen && chapters.length > 0 && (
                    <PlayerChaptersCarousel
                      chapters={chapters}
                      currentChapter={currentChapter}
                      focusedChapterIndex={focusedChapterIndex}
                      focusedChapterRange={focusedChapterRange}
                      onFocusChapter={setFocusedChapterIndex}
                      onSelectChapter={onSelectChapter}
                      onFocusDown={() => chaptersButtonRef.current?.focus()}
                    />
                  )}
                  <div className="grid grid-cols-[auto_1fr_auto] gap-6 items-center">
                    <Button
                      ref={(el: HTMLButtonElement | null) => {
                        playFocusRef.current = el
                        playButtonRef.current = el
                      }}
                      size="icon-lg"
                      variant="ghost"
                      onClick={onTogglePlay}
                      title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                      className={cn(
                        'cursor-pointer transition-all',
                        playFocused && 'ring-2 ring-white scale-110 bg-white text-black'
                      )}
                    >
                      {isPlaying ? <Pause className="fill-current" /> : <Play className="fill-current" />}
                    </Button>
                    <div className="relative flex-1 flex items-center">
                      <Slider
                        step={10}
                        value={[isSeeking ? seekValue : currentMovieTime]}
                        max={effectiveDuration > 0 ? effectiveDuration : 100}
                        onFocusCapture={(e) => {
                          if (e.target instanceof HTMLElement) {
                            e.target.blur()
                          }
                        }}
                        thumbContent={
                          isSeeking ? (
                            <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 flex flex-col items-center pointer-events-none select-none z-30">
                              <div className="px-2.5 py-1 rounded bg-black/90 text-white text-xs tabular-nums min-w-[8ch] text-center shadow-lg border border-white/20 whitespace-nowrap flex flex-col items-center gap-0.5">
                                {seekDisplayChapter && (
                                  <span className="text-xs text-white/75 max-w-48 truncate">
                                    {seekDisplayChapter.title}
                                  </span>
                                )}
                                <span>{formatTime(seekValue)}</span>
                              </div>
                              <div className="w-0 h-0 border-x-4 border-x-transparent border-t-4 border-t-black/90" />
                            </div>
                          ) : null
                        }
                        onValueChange={(val, details) => {
                          if (!details || details.reason === 'none') return
                          const raw = Array.isArray(val) ? val[0] : val
                          const v = Math.round(raw / 10) * 10
                          if (!isSeekingRef.current) {
                            const wasPlaying =
                              isPlayingRef.current || (videoRef.current ? !videoRef.current.paused : false)
                            wasPlayingBeforeSeekRef.current = wasPlaying
                            if (wasPlaying && videoRef.current) {
                              videoRef.current.pause()
                            }
                          }
                          setIsSeeking(true)
                          isSeekingRef.current = true
                          seekValueRef.current = v
                          setSeekValue(v)
                        }}
                        onValueCommitted={(val) => {
                          const raw = Array.isArray(val) ? val[0] : val
                          const v = Math.round(raw / 10) * 10
                          onSeekTo(v)
                        }}
                      />
                      {effectiveDuration > 0 && chapters.length > 0 && (
                        <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5">
                          {focusedChapterRange && (
                            <div
                              className="absolute -top-0.5 -bottom-0.5 bg-amber-400/90 rounded-full shadow-[0_0_10px_rgba(251,191,36,0.85)] transition-all duration-150"
                              style={{
                                left: `${focusedChapterRange.leftPct}%`,
                                width: `${focusedChapterRange.widthPct}%`,
                              }}
                            />
                          )}
                          {chapters.map((ch) => {
                            if (ch.start_seconds <= 0 || ch.start_seconds >= effectiveDuration) return null
                            const leftPct = (ch.start_seconds / effectiveDuration) * 100
                            return (
                              <div
                                key={ch.index}
                                className="absolute top-0 bottom-0 w-0.5 bg-white/70 rounded-full"
                                style={{ left: `${leftPct}%` }}
                              />
                            )
                          })}
                        </div>
                      )}
                    </div>
                    <span className="shrink-0 tabular-nums text-sm whitespace-nowrap text-right">
                      {formatTime(isSeeking ? seekValue : currentMovieTime)} / {formatTime(effectiveDuration)}
                    </span>
                  </div>

                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                    <div />
                    <div className="flex flex-wrap items-center justify-center gap-3">

                      {mediaFiles.length > 1 && (
                        <>
                          <Button
                            ref={(el: HTMLButtonElement | null) => {
                              versionFocusRef.current = el
                              versionButtonRef.current = el
                            }}
                            variant="outline"
                            onClick={() => setVersionDialogOpen(true)}
                            className={cn(
                              'cursor-pointer transition-all',
                              versionFocused && 'ring-2 ring-white scale-105 bg-white/20 text-white'
                            )}
                          >
                            Version:{' '}
                            {activeMediaFile?.label ||
                              activeMediaFile?.resolution_label ||
                              activeMediaFile?.resolution ||
                              `File #${activeMediaFile?.id}`}
                          </Button>
                          <VersionDialog
                            open={versionDialogOpen}
                            onOpenChange={setVersionDialogOpen}
                            containerRef={containerRef}
                            mediaFiles={mediaFiles}
                            selectedMediaId={selectedMediaId}
                            onSelect={onSelectMediaFile}
                          />
                        </>
                      )}

                      <Button
                        ref={(el: HTMLButtonElement | null) => {
                          audioFocusRef.current = el
                          audioButtonRef.current = el
                        }}
                        onClick={() => setAudioDialogOpen(true)}
                        className={cn(
                          'cursor-pointer transition-all',
                          audioFocused && 'ring-2 ring-white scale-105 bg-white/20 text-white'
                        )}
                      >
                        {(() => {
                          const baseLabel = selectedAudio
                            ? formatAudioTrackLabel(selectedAudio)
                            : 'No Audio Available'
                          if (!isAudioTranscoding || !transcodedAudioLabel) {
                            return <>Audio: {baseLabel}</>
                          }
                          return (
                            <>
                              <span>Audio:</span>{' '}
                              <span className="opacity-50">{baseLabel}</span>
                              <span className="ml-1.5 text-amber-300 font-medium">→ {transcodedAudioLabel}</span>
                            </>
                          )
                        })()}
                      </Button>
                      <AudioTrackDialog
                        open={audioDialogOpen}
                        onOpenChange={setAudioDialogOpen}
                        containerRef={containerRef}
                        audioTracks={activeMediaFile?.audio_tracks}
                        selectedAudioTrackId={selectedAudioTrackId}
                        onSelect={onSelectAudio}
                      />

                      <Button
                        ref={(el: HTMLButtonElement | null) => {
                          subFocusRef.current = el
                          subButtonRef.current = el
                        }}
                        onClick={() => setSubtitleDialogOpen(true)}
                        className={cn(
                          'cursor-pointer transition-all',
                          subFocused && 'ring-2 ring-white scale-105 bg-white/20 text-white'
                        )}
                      >
                        Subtitles:{' '}
                        {selectedSubtitle
                          ? formatSubtitleTrackLabel(selectedSubtitle)
                          : activeForcedSubtitle
                            ? 'Off (Forced)'
                            : 'Off'}
                      </Button>
                      <SubtitleTrackDialog
                        open={subtitleDialogOpen}
                        onOpenChange={setSubtitleDialogOpen}
                        containerRef={containerRef}
                        subtitleTracks={activeMediaFile?.subtitle_tracks}
                        selectedSubTrackId={selectedSubTrackId}
                        onSelect={onSelectSubtitle}
                      />

                      {chapters.length > 0 && (
                        <Button
                          ref={(el: HTMLButtonElement | null) => {
                            chaptersFocusRef.current = el
                            chaptersButtonRef.current = el
                          }}
                          onClick={() => {
                            if (chaptersCarouselOpen) {
                              onCloseChaptersCarousel(true)
                            } else {
                              onOpenChaptersCarousel()
                            }
                          }}
                          className={cn(
                            'cursor-pointer transition-all max-w-56 min-w-0 overflow-hidden',
                            chaptersCarouselOpen && 'ring-2 ring-white/70',
                            chaptersFocused && 'ring-2 ring-white scale-105 bg-white/20 text-white'
                          )}
                        >
                          <span className="truncate">
                            {currentChapter ? `Chapter: ${currentChapter.title}` : `Chapters (${chapters.length})`}
                          </span>
                        </Button>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      {!isWebOS() && (
                        <>
                          <Button
                            ref={(el: HTMLButtonElement | null) => {
                              muteFocusRef.current = el
                              muteButtonRef.current = el
                            }}
                            variant="ghost"
                            size="icon"
                            onClick={onToggleMute}
                            title={isMuted ? 'Unmute (m)' : 'Mute (m)'}
                            className={cn(
                              'cursor-pointer transition-all',
                              muteFocused && 'ring-2 ring-white scale-110 bg-white/20 text-white'
                            )}
                          >
                            {isMuted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
                          </Button>
                          <Button
                            ref={(el: HTMLButtonElement | null) => {
                              fullscreenFocusRef.current = el
                              fullscreenButtonRef.current = el
                            }}
                            variant="ghost"
                            size="icon"
                            onClick={onToggleFullscreen}
                            title={isFullscreen ? 'Exit Fullscreen (f)' : 'Fullscreen (f)'}
                            className={cn(
                              'cursor-pointer transition-all',
                              fullscreenFocused && 'ring-2 ring-white scale-110 bg-white/20 text-white'
                            )}
                          >
                            {isFullscreen ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </FocusContext.Provider>
    </div>
  )
}
