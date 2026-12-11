import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { MovieItem } from '#components/mao/movie-item'
import { OverlayContainer } from '#components/mao/overlay-container'
import { TitleHeroSection } from '#components/mao/title-hero-section'
import { TitleInfoDialog } from '#components/mao/title-info-dialog'
import { Carousel, CarouselContent, CarouselItem } from '#components/ui/carousel'
import { SpatialNavigation, setFocus } from '#lib/spatial-navigation'
import { useGetMovieById } from '../../api/generated/hooks/useGetMovieById'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'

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

    const activeMovie = movies.find((m) => m.id === focusedMovieId) ?? movies[0]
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
                        <Carousel
                            opts={{
                                align: 'start',
                                dragFree: true,
                                containScroll: 'trimSnaps',
                            }}
                            className="w-full"
                        >
                            <CarouselContent
                                className="-ml-4"
                                style={{ justifyContent: 'safe center' }}
                            >
                                {movies.map((movie, idx) => (
                                    <CarouselItem key={movie.id} className="basis-auto pl-4">
                                        <div className="w-[10vh]">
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
                                    </CarouselItem>
                                ))}
                            </CarouselContent>
                        </Carousel>
                    </div>
                </TitleHeroSection>
            )}
            <TitleInfoDialog open={infoOpen} onOpenChange={setInfoOpen} movie={activeMovieDetail} />
        </OverlayContainer>
    )
}
