import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { MovieItem } from '#components/mao/movie-item'
import { OverlayContainer } from '#components/mao/overlay-container'
import { TitleHeroSection } from '#components/mao/title-hero-section'
import { TitleInfoDialog } from '#components/mao/title-info-dialog'
import { Carousel, CarouselContent, CarouselItem } from '#components/ui/carousel'
import { SpatialNavigation, setFocus } from '#lib/spatial-navigation'
import { preloadImages } from '#lib/image-cache'
import { useGetMovieById } from '../../api/generated/hooks/useGetMovieById'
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
}: TitleGroupProps) {
    const navigate = useNavigate()
    const [focusedMovieId, setFocusedMovieId] = useState<number | null>(null)
    const [slideDirection, setSlideDirection] = useState(1)
    const [infoOpen, setInfoOpen] = useState(false)
    const hasInitializedFocusRef = useRef(false)
    const prevIndexRef = useRef(0)

    useEffect(() => {
        hasInitializedFocusRef.current = false
        prevIndexRef.current = 0
        setSlideDirection(1)
        setFocusedMovieId(null)
    }, [groupKey, focusKey])

    useEffect(() => {
        if (movies.length > 0 && !hasInitializedFocusRef.current) {
            hasInitializedFocusRef.current = true
            setFocusedMovieId(movies[0].id)
            const timer = setTimeout(() => {
                setFocus(`MOVIE_${trigger.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}_${movies[0].id}`)
            }, 50)
            return () => clearTimeout(timer)
        }
    }, [movies, trigger])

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
            isDialogActive={!hasTitleOpen && !infoOpen}
            onClose={onClose}
            className="flex flex-col justify-between animate-in fade-in duration-200"
        >
            {!hasTitleOpen && displayMovie && (
                <TitleHeroSection
                    movie={displayMovie}
                    fromTrigger={trigger}
                    isFromOverlay
                    fallbackBackdropUrl={fallbackBackdropUrl}
                    backdropSlideDirection={slideDirection}
                    showActions
                    focusPlayOnMount={false}
                    onPlay={() => {
                        navigate({
                            to: '/play',
                            search: { title_id: displayMovie.id, fromTrigger: trigger, from_start: false },
                        })
                    }}
                    onRestart={() => {
                        navigate({
                            to: '/play',
                            search: { title_id: displayMovie.id, fromTrigger: trigger, from_start: true },
                        })
                    }}
                    onInfo={() => setInfoOpen(true)}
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
                                        cardClassName="rounded-lg"
                                        onHoverMovie={(m) => {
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
                                        }}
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
