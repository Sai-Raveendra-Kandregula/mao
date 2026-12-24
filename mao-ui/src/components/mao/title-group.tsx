import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { MovieItem } from '#components/mao/movie-item'
import { OverlayContainer } from '#components/mao/overlay-container'
import { TitleHeroSection } from '#components/mao/title-hero-section'
import { TitleInfoDialog } from '#components/mao/title-info-dialog'
import { SpatialNavigation, setFocus } from '#lib/spatial-navigation'
import { preloadImages } from '#lib/image-cache'
import { getMovieByIdQueryOptions, useGetMovieById } from '../../api/generated/hooks/useGetMovieById'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'
import { MaoCarousel } from './perf-components/CSSCarousel'

export interface TitleGroupProps {
    focusKey: string
    backFocusKey?: string
    title?: string
    description?: string
    movies: MovieSummary[]
    trigger: string
    hasTitleOpen?: boolean
    fallbackBackdropUrl?: string
    groupKey?: string | number
    hasNextPage?: boolean
    isFetchingNextPage?: boolean
    onLoadMore?: () => void
    onClose: () => void
    onTitleSelect ?: (m : MovieSummary) => void
}

export function TitleGroup({
    focusKey,
    backFocusKey,
    title,
    description,
    movies,
    trigger,
    hasTitleOpen = false,
    fallbackBackdropUrl,
    groupKey,
    hasNextPage = false,
    isFetchingNextPage = false,
    onLoadMore,
    onClose,
    onTitleSelect
}: TitleGroupProps) {
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const [focusedMovieId, setFocusedMovieId] = useState<number | null>(null)
    const [slideDirection, setSlideDirection] = useState(1)
    const [infoOpen, setInfoOpen] = useState(false)
    const [heroSubDialogOpen, setHeroSubDialogOpen] = useState(false)
    const [stage, setStage] = useState(0)
    const hasInitializedFocusRef = useRef(false)
    const prevIndexRef = useRef(0)

    useEffect(() => {
        hasInitializedFocusRef.current = false
        prevIndexRef.current = 0
        setSlideDirection(1)
        setFocusedMovieId(null)
        setStage(0)
        let innerTimer: ReturnType<typeof setTimeout> | undefined
        const rafId = requestAnimationFrame(() => {
            setStage(1)
            innerTimer = setTimeout(() => {
                setStage(2)
            }, 60)
        })
        return () => {
            cancelAnimationFrame(rafId)
            if (innerTimer !== undefined) {
                clearTimeout(innerTimer)
            }
        }
    }, [groupKey, focusKey])

    const isCarouselMounted = stage >= 1

    useEffect(() => {
        if (isCarouselMounted && movies.length > 0 && !hasInitializedFocusRef.current) {
            hasInitializedFocusRef.current = true
            setFocusedMovieId(movies[0].id)
            const timer = setTimeout(() => {
                void setFocus(`MOVIE_${trigger.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}_${movies[0].id}`)
            }, 50)
            return () => clearTimeout(timer)
        }
    }, [isCarouselMounted, movies, trigger])

    useEffect(() => {
        if (stage < 2) return
        const t1 = setTimeout(() => void SpatialNavigation.updateAllLayouts(), 50)
        const t2 = setTimeout(() => void SpatialNavigation.updateAllLayouts(), 350)
        return () => {
            clearTimeout(t1)
            clearTimeout(t2)
        }
    }, [stage, groupKey])

    const prevTitleOpenRef = useRef(hasTitleOpen)
    useEffect(() => {
        const wasTitleOpen = prevTitleOpenRef.current
        prevTitleOpenRef.current = hasTitleOpen
        const targetId = focusedMovieId ?? movies[0]?.id
        if (wasTitleOpen && !hasTitleOpen && targetId) {
            const focusTimer = setTimeout(() => {
                SpatialNavigation.updateAllLayouts()
                setFocus(`MOVIE_${trigger.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}_${targetId}`)
            }, 50)
            const layoutTimer = setTimeout(() => {
                SpatialNavigation.updateAllLayouts()
            }, 450)
            return () => {
                clearTimeout(focusTimer)
                clearTimeout(layoutTimer)
            }
        }
    }, [hasTitleOpen, focusedMovieId, movies, trigger])

    const activeIndex = movies.findIndex((m) => m.id === focusedMovieId)
    const safeIndex = activeIndex >= 0 ? activeIndex : 0
    const activeMovie = movies[safeIndex]

    const movieIndexMap = useMemo(() => {
        const map = new Map<number, number>()
        for (let i = 0; i < movies.length; i++) {
            map.set(movies[i].id, i)
        }
        return map
    }, [movies])

    const handleHoverMovie = useCallback(
        (m: MovieSummary) => {
            const idx = movieIndexMap.get(m.id) ?? 0
            if (idx !== prevIndexRef.current) {
                setSlideDirection(idx > prevIndexRef.current ? 1 : -1)
                prevIndexRef.current = idx
            }
            setFocusedMovieId(m.id)
            if (
                hasNextPage &&
                !isFetchingNextPage &&
                onLoadMore &&
                idx >= movies.length - 6
            ) {
                onLoadMore()
            }
        },
        [movieIndexMap, hasNextPage, isFetchingNextPage, onLoadMore, movies.length]
    )

    useEffect(() => {
        if (movies.length <= 1) return
        const prevMovie = movies[(safeIndex - 1 + movies.length) % movies.length]
        const nextMovie = movies[(safeIndex + 1) % movies.length]
        preloadImages(
            [
                prevMovie?.images?.backdrop_url || prevMovie?.images?.poster_url,
                prevMovie?.images?.logo_url,
                nextMovie?.images?.backdrop_url || nextMovie?.images?.poster_url,
                nextMovie?.images?.logo_url,
            ],
            { priority: 'high' }
        )
    }, [movies, safeIndex])

    useEffect(() => {
        if (movies.length === 0) return
        const timer = setTimeout(() => {
            const end = Math.min(movies.length, safeIndex + 11)
            for (let i = safeIndex; i < end; i++) {
                const m = movies[i]
                if (!m?.id) continue
                const opts = getMovieByIdQueryOptions({ path: { id: m.id } })
                if (!queryClient.getQueryData(opts.queryKey)) {
                    void queryClient.query(opts)
                }
            }
        }, 120)
        return () => clearTimeout(timer)
    }, [queryClient, movies, safeIndex])

    const { data: activeMovieDetail } = useGetMovieById(
        { path: { id: activeMovie?.id || 0 } },
        { query: { enabled: Boolean(activeMovie?.id) } }
    )
    const displayMovie = activeMovieDetail ?? activeMovie

    return (
        <OverlayContainer
            focusKey={focusKey}
            backFocusKey={backFocusKey}
            title={title}
            description={description}
            isDialogActive={!hasTitleOpen && !infoOpen && !heroSubDialogOpen}
            onClose={onClose}
            className="flex flex-col justify-between"
        >
            {stage >= 1 && !hasTitleOpen && displayMovie && (
                <TitleHeroSection
                    movie={displayMovie}
                    fromTrigger={trigger}
                    isFromOverlay
                    isReady={stage >= 2}
                    fallbackBackdropUrl={fallbackBackdropUrl}
                    backdropSlideDirection={slideDirection}
                    showActions
                    focusPlayOnMount={false}
                    onPlay={(mediaId) => {
                        navigate({
                            to: '/play',
                            search: { title_id: displayMovie.id, mediaId, fromTrigger: trigger, from_start: false },
                        })
                    }}
                    onRestart={(mediaId) => {
                        navigate({
                            to: '/play',
                            search: { title_id: displayMovie.id, mediaId, fromTrigger: trigger, from_start: true },
                        })
                    }}
                    onInfo={() => setInfoOpen(true)}
                    onSubDialogOpenChange={setHeroSubDialogOpen}
                    className="h-full"
                >
                    <div className="w-full py-4">
                        <MaoCarousel id={`TITLE-GRP-${title}`}
                            windowClassName='w-screen -mx-16'
                            containerClassName='justify-center-safe'
                        >
                            {movies.map((movie, idx) => (
                                <div key={movie.id} className="w-[12vw]! lg:w-[10vw]! 2xl:w-[calc(8.5vw)]!">
                                    <MovieItem
                                        movie={movie}
                                        index={idx}
                                        from={trigger}
                                        saveScrollState={false}
                                        cardClassName="rounded-xl"
                                        onHoverMovie={handleHoverMovie}
                                        onSelect={onTitleSelect}
                                    />
                                </div>
                            ))}
                        </MaoCarousel>
                    </div>
                </TitleHeroSection>
            )}
            <TitleInfoDialog open={infoOpen} onOpenChange={setInfoOpen} movie={activeMovieDetail} />
        </OverlayContainer>
    )
}
