import { memo } from 'react'
import { PlayIcon } from 'lucide-react'
import { useNavigate } from '@tanstack/react-router'
import { cn } from 'cn'
import type { ChapterInfo } from '../../api/generated/types/ChapterInfo'
import { formatTime } from '../../lib/player-formatting'
import { FocusableCard } from './focusable-div'
import { MaoCarousel } from './perf-components/CSSCarousel'

interface ChapterCardProps {
    chapter: ChapterInfo
    titleId: number
    mediaFileId?: number
    fromTrigger?: string
}

const ChapterCard = memo(function ChapterCard({ chapter, titleId, mediaFileId, fromTrigger }: ChapterCardProps) {
    const navigate = useNavigate()

    const actuallyHasChapterTitle = Number.isNaN(parseInt(chapter.title.replace("Chapter","").trim()))

    const handlePlayChapter = () => {
        navigate({
            to: '/play',
            search: {
                title_id: titleId,
                mediaId: mediaFileId,
                start_at: chapter.start_seconds,
                fromTrigger,
            },
        })
    }

    return (
        <FocusableCard
            focusKey={`TITLE_CHAPTER_${chapter.index}`}
            focusRing
            onEnterPress={handlePlayChapter}
            className={cn(
                'group grid grid-cols-1 grid-rows-[1fr_auto] h-full w-fit overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/70 text-left',
                // "basis-64 sm:basis-72",
                'hover:border-zinc-600 hover:bg-zinc-900',
            )}
        >
            <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
                {chapter.thumbnail_url ? (
                    <img
                        src={chapter.thumbnail_url}
                        alt={chapter.title}
                        loading="eager"
                        decoding="async"
                        className="h-full aspect-video object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-zinc-400">
                        No Thumbnail
                    </div>
                )}
                <div className="absolute inset-0 bg-linear-to-t from-black/70 via-transparent to-transparent" />
                <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                    <div className="flex size-10 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-xs">
                        <PlayIcon className="size-4 fill-current translate-x-0.5" />
                    </div>
                </div>
                <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 text-xs tabular-nums text-zinc-200 backdrop-blur-xs">
                    {formatTime(Math.floor(chapter.start_seconds))}
                </span>
            </div>
            <div className="flex flex-col gap-0.5 p-3">
                {/* <span className="text-xs tabular-nums text-zinc-400">
                    Chapter {chapter.index}
                </span> */}
                <span className="truncate text-sm font-semibold text-white">
                    {actuallyHasChapterTitle && `${chapter.index}. `}{chapter.title}
                </span>
            </div>
        </FocusableCard>
    )
})

interface ChaptersSectionProps {
    chapters: ChapterInfo[]
    titleId: number
    mediaFileId?: number
    fromTrigger?: string
}

export const ChaptersSection = memo(function ChaptersSection({ chapters, titleId, mediaFileId, fromTrigger }: ChaptersSectionProps) {
    if (!chapters || chapters.length === 0) return null

    return (
        <div className="mb-12 h-[32.5vh] grid grid-cols-1 grid-rows-[auto_1fr]">
            <div className="mb-6 px-8 lg:px-16 flex items-center justify-between">
                <div>
                    <h2 className="text-2xl font-bold tracking-tight text-white">Chapters</h2>
                </div>
            </div>

            <div className="relative w-full min-w-0 min-h-0 h-full px-0!">
                <MaoCarousel
                    id='CHAPTERS_SECTION'
                    windowClassName="w-full h-full mx-0 px-8 lg:px-16"
                    containerClassName='*:w-auto h-full'
                    autoSizeChildren={false}
                >
                    {chapters.map((chapter) => (
                        <ChapterCard
                            key={chapter.index}
                            chapter={chapter}
                            titleId={titleId}
                            mediaFileId={mediaFileId}
                            fromTrigger={fromTrigger}
                        />
                    ))}
                </MaoCarousel>
            </div>
        </div>
    )
})
