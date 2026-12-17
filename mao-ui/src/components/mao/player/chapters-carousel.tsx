import { cn } from 'cn'
import { FocusableCard } from '#components/mao/focusable-div'
import { MaoCarousel } from '#components/mao/perf-components/CSSCarousel'
import { formatTime } from '#lib/player-formatting'
import { setFocus } from '#lib/spatial-navigation'
import type { ChapterInfo } from '../../../api/generated/types/ChapterInfo'

export interface PlayerChaptersCarouselProps {
  chapters: ChapterInfo[]
  currentChapter: ChapterInfo | null
  focusedChapterIndex: number | null
  focusedChapterRange: {
    chapter: ChapterInfo
    startSeconds: number
    endSeconds: number
  } | null
  onFocusChapter: (index: number) => void
  onSelectChapter: (startSeconds: number) => void
  onFocusDown: () => void
}

export function PlayerChaptersCarousel({
  chapters,
  currentChapter,
  focusedChapterIndex,
  focusedChapterRange,
  onFocusChapter,
  onSelectChapter,
  onFocusDown,
}: PlayerChaptersCarouselProps) {
  return (
    <div className="mb-2 min-w-0">
      <div className="mb-3 flex items-center justify-between gap-4">
        <span className="text-sm font-medium text-white/90">
          Chapters ({chapters.length})
        </span>
        {focusedChapterRange && (
          <span className="truncate text-xs font-mono text-amber-300/95">
            {focusedChapterRange.chapter.title} • {formatTime(focusedChapterRange.startSeconds)} – {formatTime(focusedChapterRange.endSeconds)}
          </span>
        )}
      </div>
      <MaoCarousel
        id="PLAYER_CHAPTERS_CAROUSEL"
        align="center"
        windowClassName="w-screen -mx-16 px-16"
        containerClassName="gap-4"
      >
        {chapters.map((ch) => {
          const isCurrent = currentChapter?.index === ch.index
          return (
            <FocusableCard
              key={ch.index}
              focusKey={`PLAYER_CHAPTER_${ch.index}`}
              focusRing
              onFocus={() => onFocusChapter(ch.index)}
              onEnterPress={() => onSelectChapter(ch.start_seconds)}
              onArrowPress={(direction) => {
                if (direction === 'down') {
                  void setFocus('PLAYER_CHAPTERS')
                  onFocusDown()
                  return false
                }
                if (direction === 'up') {
                  return false
                }
                return true
              }}
              className={cn(
                'group flex w-56 shrink-0 flex-col overflow-hidden rounded-xl border bg-zinc-900/85 text-left transition-colors cursor-pointer',
                focusedChapterIndex === ch.index
                  ? 'border-amber-400/90 bg-zinc-900'
                  : isCurrent
                    ? 'border-white/50'
                    : 'border-white/15 hover:border-white/40'
              )}
            >
              <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
                {ch.thumbnail_url ? (
                  <img
                    src={ch.thumbnail_url}
                    alt={ch.title}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs font-mono text-zinc-500">
                    Chapter {ch.index}
                  </div>
                )}
                <div className="absolute inset-0 bg-linear-to-t from-black/75 via-transparent to-transparent" />
                <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] text-zinc-100">
                  {formatTime(ch.start_seconds)}
                </span>
                {isCurrent && (
                  <span className="absolute top-1.5 left-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-black">
                    Current
                  </span>
                )}
              </div>
              <div className="px-3 py-2">
                <p className="truncate text-xs font-medium text-white">
                  {ch.title || `Chapter ${ch.index}`}
                </p>
              </div>
            </FocusableCard>
          )
        })}
      </MaoCarousel>
    </div>
  )
}
