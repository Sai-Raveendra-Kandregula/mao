import { useEffect, useRef, useState } from 'react'
import { MovieItem } from '#components/mao/movie-item'
import { OverlayContainer } from '#components/mao/overlay-container'
import { TitleHeroSection } from '#components/mao/title-hero-section'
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
    onClose,
}: TitleGroupProps) {
    const [focusedMovieId, setFocusedMovieId] = useState<number | null>(null)
    const hasInitializedFocusRef = useRef(false)

    useEffect(() => {
        hasInitializedFocusRef.current = false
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
            isDialogActive={!hasTitleOpen}
            onClose={onClose}
            className="flex flex-col justify-between animate-in fade-in duration-200"
        >
            {!hasTitleOpen && displayMovie && (
                <TitleHeroSection
                    movie={displayMovie}
                    fromTrigger={trigger}
                    isFromOverlay
                    fallbackBackdropUrl={fallbackBackdropUrl}
                    showActions={false}
                    className="h-full"
                >
                    <div className="w-full max-h-[42vh] overflow-y-auto scrollbar-none px-2 py-4">
                        <div className="flex flex-wrap justify-center gap-4">
                            {movies.map((movie, idx) => (
                                <div key={movie.id} className="w-40 shrink-0 sm:w-44 md:w-48 lg:w-52">
                                    <MovieItem
                                        movie={movie}
                                        index={idx}
                                        from={trigger}
                                        saveScrollState={false}
                                        onHoverMovie={(m) => setFocusedMovieId(m.id)}
                                    />
                                </div>
                            ))}
                        </div>
                    </div>
                </TitleHeroSection>
            )}
        </OverlayContainer>
    )
}
