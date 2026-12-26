import { useContext, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { markMovieItemClick } from '#components/mao/movie-item'
import { getSavedHomeScroll, saveCurrentHomeScroll } from '#lib/scroll-memory'
import { SpatialFocusGroupContext, setFocus } from '#lib/spatial-navigation'
import { getCachedImageUrl, preloadImages } from '#lib/image-cache'
import { getMovieByIdQueryOptions } from '../../api/generated/hooks/useGetMovieById'
import type { MovieDetails } from '../../api/generated/types/MovieDetails'
import { ArrowRight } from 'lucide-react'
import { FocusingButton } from '#components/focus-btn'

const backdropSweepVariants = {
    enter: (dir: number) => ({
        x: dir >= 0 ? '8%' : '-8%',
        opacity: 0,
        scale: 1.04,
    }),
    center: {
        x: '0%',
        opacity: 1,
        scale: 1,
    },
    exit: (dir: number) => ({
        x: dir >= 0 ? '-8%' : '8%',
        opacity: 0,
    }),
}

export function HeroSpotlight({ movies }: { movies: MovieDetails[] }) {
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const lastNavRef = useRef(0)
    const [activeIndex, setActiveIndex] = useState(0)
    const [slideDirection, setSlideDirection] = useState(1)

    const safeIndex = movies.length > 0 ? activeIndex % movies.length : 0
    const activeMovie = movies[safeIndex]

    const handleNavigate = () => {
        if (!activeMovie) return
        const now = Date.now()
        if (now - lastNavRef.current < 400) return
        lastNavRef.current = now
        saveCurrentHomeScroll('HERO_SPOTLIGHT')
        markMovieItemClick(activeMovie.id, 'spotlight')
        navigate({
            to: '/title-{$id}',
            params: {
                id: `${activeMovie.id}`
            },
            search: { fromTrigger: 'spotlight' },
        })
    }

    const { focusable: groupFocusable } = useContext(SpatialFocusGroupContext)

    const hasActiveMovie = Boolean(activeMovie)

    useEffect(() => {
        if (!groupFocusable || !hasActiveMovie) return
        const { focusKey } = getSavedHomeScroll()
        if (focusKey && focusKey !== 'HERO_SPOTLIGHT') return
        void setFocus('HERO_SPOTLIGHT')
    }, [hasActiveMovie, groupFocusable])

    useEffect(() => {
        if (activeMovie) {
            queryClient.prefetchQuery(getMovieByIdQueryOptions({ path: { id: activeMovie.id } }))
        }
    }, [activeMovie, queryClient])

    useEffect(() => {
        if (movies.length <= 1) return
        const prevMovie = movies[(safeIndex - 1 + movies.length) % movies.length]
        const nextMovie = movies[(safeIndex + 1) % movies.length]
        preloadImages([
            prevMovie?.images?.backdrop_url || prevMovie?.images?.poster_url,
            prevMovie?.images?.logo_url,
            nextMovie?.images?.backdrop_url || nextMovie?.images?.poster_url,
            nextMovie?.images?.logo_url,
        ], { priority: 'high' })
    }, [movies, safeIndex])

    useEffect(() => {
        const urlsToPreload = movies.flatMap((m) => [
            m.images?.backdrop_url || m.images?.poster_url,
            m.images?.logo_url,
        ])
        if (urlsToPreload.length === 0) return

        let idleId: number | undefined
        const timer = setTimeout(() => {
            if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
                idleId = window.requestIdleCallback(() => preloadImages(urlsToPreload))
            } else {
                preloadImages(urlsToPreload)
            }
        }, 250)

        return () => {
            clearTimeout(timer)
            if (idleId !== undefined && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
                window.cancelIdleCallback(idleId)
            }
        }
    }, [movies])

    if (!activeMovie) {
        return null
    }

    const backdropUrl = getCachedImageUrl(activeMovie.images?.backdrop_url || activeMovie.images?.poster_url)
    const logoUrl = getCachedImageUrl(activeMovie.images?.logo_url)
    const genresText = (activeMovie.genres || [])
        .slice(0, 2)
        .map((g) => g.name)
        .filter(Boolean)
        .join(' • ')
    const year = activeMovie.release_date ? activeMovie.release_date.slice(0, 4) : ''

    const subtitleSummary = activeMovie.overview

    return (
        <>
            {/* Full-bleed Backdrop spanning ~90% of window height (underlaps header, spotlight info, and first row) */}
            <div className="animate-home-fade-in pointer-events-none absolute inset-x-0 top-0 z-0 h-[88vh] min-h-150 overflow-hidden select-none">
                <AnimatePresence initial={false} custom={slideDirection} mode="popLayout">
                    {backdropUrl && (
                        <motion.img
                            key={activeMovie.id}
                            custom={slideDirection}
                            variants={backdropSweepVariants}
                            initial="enter"
                            animate="center"
                            exit="exit"
                            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                            src={backdropUrl}
                            alt={activeMovie.title}
                            loading='eager'
                            decoding='async'
                            fetchPriority='high'
                            className="h-full w-full object-cover object-center"
                        />
                    )}
                </AnimatePresence>

                {/* Cinematic Scrims blending seamlessly into bg-popover on left & bottom */}
                <div className="absolute inset-0 bg-linear-to-r from-popover via-popover/75 via-30% to-transparent" />
                <div className="absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-t from-popover via-popover/75 to-transparent" />
                <div className="absolute inset-x-0 top-0 h-44 bg-linear-to-b from-popover/80 via-popover/30 via-55% to-transparent" />
            </div>

            <section
                data-hero="true"
                className="relative z-10 animate-home-fade-in flex h-[60vh] min-h-115 w-full flex-col justify-end px-8 pb-8 lg:px-16 select-none"
            >
                {/* Left-aligned Movie Info & Only Focusable Button */}
                <div className="max-w-2xl">
                    <AnimatePresence mode="wait">
                        <motion.div
                            key={activeMovie.id}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.28, ease: 'easeOut' }}
                            className="space-y-4"
                        >
                            {logoUrl ? (
                                <img
                                    src={logoUrl}
                                    alt={activeMovie.title}
                                    className="max-h-28 w-auto max-w-md object-contain object-left drop-shadow-2xl md:max-h-32"
                                />
                            ) : (
                                <h1 className="text-4xl font-black tracking-tight text-white drop-shadow-xl md:text-6xl">
                                    {activeMovie.title}
                                </h1>
                            )}

                            <div className="flex flex-wrap items-center gap-2.5 text-base font-medium text-zinc-200">
                                {year && <span className="text-zinc-300">{year}</span>}
                                {activeMovie.certification && (
                                    <span className="rounded-sm border border-foreground/70 px-2 py-px text-sm font-semibold text-foreground">
                                        {activeMovie.certification}
                                    </span>
                                )}
                                {genresText && <span>{genresText}</span>}
                            </div>

                            {subtitleSummary && (
                                <p className="line-clamp-2 max-w-xl text-base leading-snug text-zinc-200/90 drop-shadow-sm">
                                    {subtitleSummary}
                                </p>
                            )}
                        </motion.div>
                    </AnimatePresence>

                    <div className="mt-5">
                        <FocusingButton
                            size={'lg'}
                            focusKey={'HERO_SPOTLIGHT'}
                            onFocus={() => {
                                if (activeMovie) {
                                    queryClient.query(getMovieByIdQueryOptions({ path: { id: activeMovie.id } }))
                                }
                            }}
                            blockScrollPosition='end'
                            onClick={(e) => {
                                e.preventDefault()
                                handleNavigate()
                            }}
                            onArrowPress={(direction) => {
                                if (direction === 'up') {
                                    setFocus('NAV_HEADER')
                                    return false
                                }
                                if (movies.length > 1 && direction === 'left') {
                                    setSlideDirection(-1)
                                    setActiveIndex((prev) => (prev - 1 + movies.length) % movies.length)
                                    return false
                                }
                                if (movies.length > 1 && direction === 'right') {
                                    setSlideDirection(1)
                                    setActiveIndex((prev) => (prev + 1) % movies.length)
                                    return false
                                }
                                return true
                            }}
                            nativeButton={false}
                            render={
                                <Link
                                    to="/title-{$id}"
                                    params={{
                                        id: `${activeMovie.id}`
                                    }}
                                    search={{ fromTrigger: 'spotlight' }}
                                >
                                    Go to Movie <ArrowRight />
                                </Link>
                            }
                        />
                    </div>
                </div>

                {/* Pagination Dots */}
                {movies.length > 1 && (
                    <div className="absolute bottom-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5">
                        {movies.map((m, idx) => {
                            const isActive = idx === safeIndex
                            return (
                                <button
                                    key={m.id}
                                    type="button"
                                    tabIndex={-1}
                                    aria-label={`Show featured title ${m.title}`}
                                    onClick={() => {
                                        setSlideDirection(idx >= safeIndex ? 1 : -1)
                                        setActiveIndex(idx)
                                    }}
                                    className={cn(
                                        'h-1.5 cursor-pointer rounded-full transition-all duration-200',
                                        isActive ? 'w-5 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/70'
                                    )}
                                />
                            )
                        })}
                    </div>
                )}
            </section>
        </>
    )
}
