import { memo } from 'react'
import { PlayIcon } from 'lucide-react'
import { useNavigate } from '@tanstack/react-router'
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '#components/ui/carousel'
import { FocusContext, useFocusable } from '#lib/spatial-navigation'
import { cn } from 'cn'
import type { ChapterInfo } from '../../api/generated/types/ChapterInfo'
import { formatDuration } from '../../utils/time'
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
                'group flex w-full flex-col overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/70 text-left',
                "basis-64 sm:basis-72",
                'hover:border-zinc-600 hover:bg-zinc-900',
            )}
        >
            <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
                {chapter.thumbnail_url ? (
                    <img
                        src={chapter.thumbnail_url}
                        alt={chapter.title}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs font-mono text-zinc-600">
                        Chapter {chapter.index}
                    </div>
                )}
                <div className="absolute inset-0 bg-linear-to-t from-black/70 via-transparent to-transparent" />
                <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                    <div className="flex size-10 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-xs">
                        <PlayIcon className="size-4 fill-current translate-x-0.5" />
                    </div>
                </div>
                <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[12px] text-zinc-200 backdrop-blur-xs">
                    {formatDuration(Math.floor(chapter.start_seconds))}
                </span>
            </div>
            <div className="flex flex-col gap-0.5 p-3">
                <span className="font-mono text-[12px] text-zinc-400">
                    Chapter {chapter.index}
                </span>
                <span className="truncate text-sm font-semibold text-white">
                    {chapter.title}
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
            <div className="mb-12">
                <div className="mb-6 px-8 lg:px-16 flex items-center justify-between">
                    <div>
                        <h2 className="text-2xl font-bold tracking-tight text-white">Chapters</h2>
                    </div>
                </div>

                <div className="relative">
                    <MaoCarousel 
                        id='CHAPTERS_SECTION'
                        windowClassName='w-full mx-0 px-8 lg:px-16'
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
