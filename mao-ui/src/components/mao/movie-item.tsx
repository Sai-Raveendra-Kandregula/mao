import { useNavigate } from "@tanstack/react-router"
import type { MovieSummary } from "../../api/generated/types/MovieSummary"
import { cn } from "cn"
import { Film, Star } from "lucide-react"
import { memo, useEffect, useRef } from "react"
import { motion } from "motion/react"
import { useQueryClient } from "@tanstack/react-query"
import { getMovieByIdQueryOptions } from "../../api/generated/hooks/useGetMovieById"
import { saveCurrentHomeScroll } from "#lib/scroll-memory"
import { getCachedImageUrl, preloadImages } from "#lib/image-cache"
import { MotionLink } from "#components/motion-components"
import { FocusableCard } from "./focusable-div"
import { formatDuration } from "../../utils/time"
import { useFocusDrilldownContext } from "#components/focus-drill-down-context"

let lastMovieClick: { id: number; from: string; time: number } | null = null

export function markMovieItemClick(id: number, from: string) {
    lastMovieClick = { id, from, time: Date.now() }
}

export function shouldAnimateFromMovieItem(id: number, from?: string): boolean {
    if (!lastMovieClick) return false
    return (
        lastMovieClick.id === id &&
        lastMovieClick.from === (from || '') &&
        Date.now() - lastMovieClick.time < 1000
    )
}

export function clearMovieItemClick() {
    lastMovieClick = null
}

export const MovieItem = memo(function MovieItem({
    movie,
    index: _index,
    onHoverMovie,
    showRating = false,
    prefetch = false,
    from,
    linkTo = '.',
    onSelect,
    saveScrollState = true,
    cardClassName,
    showProgress = false,
    playOnEnter = false,
    orientation = "portrait",
}: {
    movie: MovieSummary
    index?: number
    onHoverMovie?: (movie: MovieSummary) => void
    showRating?: boolean
    prefetch?: boolean
    from: string
    linkTo?: '.' | '/'
    onSelect?: (movie: MovieSummary) => void
    saveScrollState?: boolean
    cardClassName?: string
    showProgress?: boolean
    playOnEnter?: boolean
    orientation?: "portrait" | "landscape"
}) {
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const itemFocusKey = `MOVIE_${from.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}_${movie.id}`
    const focusDDCtx = useFocusDrilldownContext()
    const lastNavRef = useRef(0)


    const progress = movie.watch_progress
    const progressPercent = progress
        ? Math.min(100, Math.round((progress.position_seconds / (progress.duration_seconds || 1)) * 100))
        : 0

    const handleNavigate = () => {
        const now = Date.now()
        if (now - lastNavRef.current < 400) return
        lastNavRef.current = now
        if (saveScrollState) {
            saveCurrentHomeScroll(itemFocusKey)
        }
        if (playOnEnter && progress) {
            void navigate({
                to: '/play',
                search: {
                    title_id: movie.id,
                    mediaId: progress.media_file_id ?? undefined,
                    audio: progress.audio_track_id ?? undefined,
                    sub: progress.subtitle_track_id ?? undefined,
                },
            })
            return
        }
        focusDDCtx?.setPreNavigationFocusKey(itemFocusKey)
        preloadImages([backdropUrl, logoUrl], { priority: 'high' })
        queryClient.query(getMovieByIdQueryOptions({ path: { id: movie.id } }))
        markMovieItemClick(movie.id, from)
        if (onSelect) {
            onSelect(movie)
        }
        else {
            navigate({ to: linkTo, search: (prev) => ({ ...prev, title_id: movie.id, fromTrigger: from }) })
        }
    }

    const pUrlRaw = orientation === "landscape" ? (
        movie.images?.wide_poster_url || movie.images?.backdrop_url ||
        movie.images?.poster_thumb_url || movie.images?.poster_url
    ) : (movie.images?.poster_thumb_url || movie.images?.poster_url)
    const posterUrl = getCachedImageUrl(pUrlRaw)
    const backdropUrl = movie.images?.backdrop_url || movie.images?.poster_url
    const logoUrl = movie.images?.logo_url

    const preloadTimerID = useRef(-1)

    useEffect(() => {
        if (preloadTimerID.current > 0) {
            return () => clearTimeout(preloadTimerID.current)
        }
    }, [preloadTimerID.current])

    useEffect(() => {
        if (!backdropUrl && !logoUrl) return

        let idleId: number | undefined
        const timer = setTimeout(() => {
            if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
                idleId = window.requestIdleCallback(() => preloadImages([backdropUrl, logoUrl]))
            } else {
                preloadImages([backdropUrl, logoUrl])
            }
        }, 350)

        return () => {
            clearTimeout(timer)
            if (idleId !== undefined && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
                window.cancelIdleCallback(idleId)
            }
        }
    }, [backdropUrl, logoUrl])

    return (
        <FocusableCard
            focusKey={itemFocusKey}
            onFocus={() => {
                onHoverMovie?.(movie)
                queryClient.query(getMovieByIdQueryOptions({ path: { id: movie.id } }))

                const timer = setTimeout(() => {
                    preloadImages([backdropUrl, logoUrl], { priority: 'high' })
                }, 120)
                preloadTimerID.current = timer
            }}
            onEnterPress={() => {
                handleNavigate()
            }}
            className="h-full min-h-0"
        >
            <MotionLink
                to={linkTo}
                search={(prev) => ({ ...prev, fromTrigger: from, title_id: movie.id })}
                onClick={(e) => {
                    e.preventDefault()
                    handleNavigate()
                }}
                onMouseEnter={() => {
                    onHoverMovie?.(movie)
                    preloadImages([backdropUrl, logoUrl], { priority: 'high' })
                    queryClient.query(getMovieByIdQueryOptions({ path: { id: movie.id } }))
                }}
                preload={prefetch ? "intent" : prefetch}
                className="min-h-0 h-full grid grid-cols-1 grid-rows-[1fr_auto] gap-1"
            >
                {/* Poster Card Container */}
                <div className={cn(
                    'relative rounded-3xl overflow-clip',
                    'group-data-[focused=true]:border-4 group-data-[focused=true]:border-white',
                    'group-hover:border-4 group-hover:border-white',
                    "min-h-0 min-w-0",
                    orientation === "landscape" ? "aspect-video h-full max-h-full rounded-2xl" : "aspect-2/3 w-full",
                    cardClassName
                )}>
                    {posterUrl ? (
                        <motion.img
                            // layout={focused}
                            // layoutId={`title-${from}-${movie.id}-bg`}
                            key={`title-${from}-${movie.id}-bg`}
                            transition={{ type: 'tween', duration: 0.6, ease: 'easeOut' }}
                            src={posterUrl}
                            alt={movie.title}
                            decoding="async"
                            className="h-full w-full object-cover"
                            loading="eager"
                        />
                    ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center">
                            <Film className="h-10 w-10 text-zinc-600" />
                            <span className="mt-2 text-xs font-medium text-zinc-400">
                                {movie.title}
                            </span>
                        </div>
                    )}

                    {progress && (
                        <>
                            <div className="absolute bottom-0 left-0 right-0 px-4 pb-4 pt-10 bg-linear-to-t from-black to-transparent">
                                <div className="h-2 border border-border/50 rounded-full bg-gray-700/75 overflow-hidden">
                                    <div
                                        className="h-full bg-white rounded-full transition-all"
                                        style={{ width: `${progressPercent}%` }}
                                    />
                                </div>
                            </div>
                        </>
                    )}
                </div>

                {
                    progress && showProgress &&
                    <div className="pt-2 w-0 min-w-full flex flex-col gap-0.5 opacity-80 px-2">
                        <b className="text-lg inline-block max-w-full truncate">
                            {movie.title}
                        </b>
                        <span className="text-sm opacity-75">
                            {formatDuration(progress.duration_seconds - progress.position_seconds)} left
                        </span>
                    </div>

                }

                {/* Rating Badge Overlay */}
                {showRating && typeof movie.vote_average === 'number' && movie.vote_average > 0 && (
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-md bg-black/90 border border-zinc-700/80 px-2 py-0.75 text-xs font-semibold text-amber-400">
                        <Star className="h-3 w-3 fill-current text-current" />
                        {movie.vote_average.toFixed(1)}
                    </div>
                )}
            </MotionLink>
        </FocusableCard>
    )
})