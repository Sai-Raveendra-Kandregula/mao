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
    saveScrollState = true,
    cardClassName,
}: {
    movie: MovieSummary
    index?: number
    onHoverMovie?: (movie: MovieSummary) => void
    showRating?: boolean
    prefetch?: boolean
    from: string
    linkTo?: '.' | '/'
    saveScrollState?: boolean
    cardClassName?: string
}) {
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const lastNavRef = useRef(0)

    const itemFocusKey = `MOVIE_${from.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}_${movie.id}`

    const handleNavigate = () => {
        const now = Date.now()
        if (now - lastNavRef.current < 400) return
        lastNavRef.current = now
        if (saveScrollState) {
            saveCurrentHomeScroll(itemFocusKey)
        }
        preloadImages([backdropUrl, logoUrl], { priority: 'high' })
        queryClient.query(getMovieByIdQueryOptions({ path: { id: movie.id } }))
        markMovieItemClick(movie.id, from)
        navigate({ to: linkTo, search: (prev) => ({ ...prev, title_id: movie.id, fromTrigger: from }) })
    }


    const posterUrl = getCachedImageUrl(movie.images?.poster_thumb_url || movie.images?.poster_url)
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
            >
                {/* Poster Card Container */}
                <div className={cn(
                    'rounded-xl overflow-clip',
                    'group-data-[focused=true]:border-4 group-data-[focused=true]:border-white',
                    'group-hover:border-4 group-hover:border-white',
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
                            loading="lazy"
                        />
                    ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center">
                            <Film className="h-10 w-10 text-zinc-600" />
                            <span className="mt-2 text-xs font-medium text-zinc-400">
                                {movie.title}
                            </span>
                        </div>
                    )}
                </div>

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