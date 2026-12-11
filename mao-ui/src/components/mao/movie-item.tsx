import { useNavigate } from "@tanstack/react-router"
import type { MovieSummary } from "../../api/generated/types/MovieSummary"
import { cn } from "cn"
import { Film, Star } from "lucide-react"
import { useFocusable } from "#lib/spatial-navigation"
import { memo, useEffect, useRef } from "react"
import { motion } from "motion/react"
import { useQueryClient } from "@tanstack/react-query"
import { getMovieByIdQueryOptions } from "../../api/generated/hooks/useGetMovieById"
import { saveCurrentHomeScroll } from "#lib/scroll-memory"
import { getCachedImageUrl, preloadImages } from "#lib/image-cache"
import { MotionLink } from "#components/motion-components"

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
    showTitle = true,
    showYear = true,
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
    showTitle?: boolean
    showYear?: boolean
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
        void queryClient.prefetchQuery(getMovieByIdQueryOptions({ path: { id: movie.id } }))
        markMovieItemClick(movie.id, from)
        navigate({ to: linkTo, search: (prev) => ({ ...prev, title_id: movie.id, fromTrigger: from }) })
    }

    const { ref, focused } = useFocusable({
        focusKey: itemFocusKey,
        onFocus: () => {
            onHoverMovie?.(movie)
            void queryClient.prefetchQuery(getMovieByIdQueryOptions({ path: { id: movie.id } }))
        },
        onEnterPress: () => {
            handleNavigate()
        },
    })

    const posterUrl = getCachedImageUrl(movie.images?.poster_thumb_url || movie.images?.poster_url)
    const backdropUrl = movie.images?.backdrop_url || movie.images?.poster_url
    const logoUrl = movie.images?.logo_url

    useEffect(() => {
        if (!focused) return
        if (ref.current) {
            ref.current.scrollIntoView({
                behavior: 'smooth',
                block: 'center',
                inline: 'start',
            })
        }
        const timer = setTimeout(() => {
            preloadImages([backdropUrl, logoUrl], { priority: 'high' })
        }, 120)
        return () => clearTimeout(timer)
    }, [focused, ref, backdropUrl, logoUrl])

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
        <MotionLink
            ref={ref}
            to={linkTo}
            search={(prev) => ({ ...prev, fromTrigger: from, title_id: movie.id })}
            onClick={(e) => {
                e.preventDefault()
                handleNavigate()
            }}
            onMouseEnter={() => {
                onHoverMovie?.(movie)
                preloadImages([backdropUrl, logoUrl], { priority: 'high' })
                queryClient.prefetchQuery(getMovieByIdQueryOptions({ path: { id: movie.id } }))
            }}
            className={cn(
                "group block select-none focus:outline-none!",
                "scroll-ml-8 lg:scroll-ml-16 scroll-mr-8 lg:scroll-mr-16",
                "will-change-transform transition-transform duration-250 ease-out transform-gpu",
                "focus:scale-104",
            )}
            preload={prefetch ? "intent" : prefetch}
        >
            {/* Poster Card Container */}
            <div
                className={cn(
                    'relative aspect-2/3 w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900 shadow-sm',
                    focused && 'border-4 border-white',
                    'group-hover:border-4 group-hover:border-white',
                    'group-focus:border-4 group-focus:border-white',
                    cardClassName
                )}
            >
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

                {/* Rating Badge Overlay */}
                {showRating && typeof movie.vote_average === 'number' && movie.vote_average > 0 && (
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-md bg-black/90 border border-zinc-700/80 px-2 py-0.75 text-xs font-semibold text-amber-400">
                        <Star className="h-3 w-3 fill-current text-current" />
                        {movie.vote_average.toFixed(1)}
                    </div>
                )}
            </div>

            {/* Movie Metadata Label below Poster */}
            {
                showTitle || showYear &&
                <div className="mt-3 px-1">
                    {
                        showTitle &&
                        <h3 className="truncate text-sm font-semibold text-zinc-100 transition-colors group-hover:text-amber-400">
                            {movie.title}
                        </h3>
                    }
                    {
                        showYear &&
                        <div className="mt-0.5 flex items-center justify-between text-xs text-zinc-400">
                            <span>
                                {movie.release_date
                                    ? movie.release_date.split('-')[0]
                                    : 'N/A'}
                            </span>
                        </div>
                    }
                </div>
            }
        </MotionLink>
    )
})