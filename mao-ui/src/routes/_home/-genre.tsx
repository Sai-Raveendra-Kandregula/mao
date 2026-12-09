import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { FocusingButton } from '#components/focus-btn'
import { MovieItem } from '#components/mao/movie-item'
import { Carousel, CarouselContent, CarouselItem } from '#components/ui/carousel'
import { FocusContext, SpatialNavigation, setFocus, useFocusable } from '#lib/spatial-navigation'
import { useGetMovies } from '../../api/generated/hooks/useGetMovies'
import { useGetMovieById } from '../../api/generated/hooks/useGetMovieById'

export function GenrePreview() {
    const navigate = useNavigate()
    const { genre_name, fromTrigger, title_id } = useSearch({
        from: '/_home',
    })
    const selectedGenre = genre_name || ''
    const trigger = fromTrigger || 'home_genre'
    const hasTitleOpen = Boolean(title_id)

    const { data: movies = [] } = useGetMovies(
        {
            query: {
                genre: selectedGenre ? [selectedGenre] : undefined,
                sort: 'rating',
                limit: 50,
            },
        },
        { query: { enabled: Boolean(selectedGenre) } }
    )
    const [focusedMovieId, setFocusedMovieId] = useState<number | null>(null)
    const hasInitializedFocusRef = useRef(false)

    const { ref: dialogRef, focusKey: dialogFocusKey } = useFocusable({
        focusKey: 'GENRE_PREVIEW',
        isFocusBoundary: true,
        trackChildren: true,
    })

    const handleClose = useCallback(() => {
        if (history.length > 1) {
            history.back()
        } else {
            navigate({
                to: '.',
                search: (prev) => ({ ...prev, genre_name: undefined }),
            })
        }
    }, [navigate])

    useEffect(() => {
        hasInitializedFocusRef.current = false
        setFocusedMovieId(null)
    }, [selectedGenre])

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

    useEffect(() => {
        const onCloseDialog = () => {
            if (!hasTitleOpen) {
                handleClose()
            }
        }
        window.addEventListener('mao:close-dialog', onCloseDialog)
        return () => {
            window.removeEventListener('mao:close-dialog', onCloseDialog)
        }
    }, [hasTitleOpen, handleClose])

    const activeMovie = movies.find((m) => m.id === focusedMovieId) ?? movies[0]
    const { data: activeMovieDetail } = useGetMovieById(
        { path: { id: activeMovie?.id || 0 } },
        { query: { enabled: Boolean(selectedGenre && activeMovie?.id) } }
    )

    if (!selectedGenre) {
        return null
    }

    const displayMovie = activeMovieDetail ?? activeMovie
    const backdropUrl =
        displayMovie?.images?.backdrop_url ||
        displayMovie?.images?.poster_url
    const logoUrl = activeMovieDetail?.images?.logo_url

    return (
        <FocusContext.Provider value={dialogFocusKey}>
            <div
                ref={dialogRef}
                role={hasTitleOpen ? undefined : 'dialog'}
                aria-modal={hasTitleOpen ? undefined : 'true'}
                className="fixed top-0 left-0 z-100 flex h-screen w-screen flex-col justify-between overflow-hidden bg-zinc-950 animate-in fade-in duration-200"
            >
                {!hasTitleOpen && (
                    <AnimatePresence initial={false}>
                        {backdropUrl && (
                            <motion.img
                                key={backdropUrl}
                                layoutId={activeMovie ? `title-${trigger}-${activeMovie.id}-backdrop` : undefined}
                                src={backdropUrl}
                                alt={displayMovie?.title || selectedGenre}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: 0.4, ease: 'easeOut' }}
                                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                            />
                        )}
                    </AnimatePresence>
                )}
                <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-black via-black/45 to-black/25" />

                <div className="relative h-full z-10 flex flex-col justify-end gap-4 pb-10 bg-linear-to-tl from-black to-60% to-transparent">
                    <div className="absolute z-10 top-0 left-0 w-full flex items-center gap-4 px-8 pt-8 lg:px-16">
                        <FocusingButton
                            focusKey="GENRE_DIALOG_BACK"
                            variant="ghost"
                            size="icon-lg"
                            onClick={handleClose}
                            className="rounded-full bg-black/40 text-white backdrop-blur-sm hover:bg-black/60"
                        >
                            <ArrowLeft className="size-6" />
                        </FocusingButton>
                        <div>
                            <h2 className="text-2xl font-bold tracking-tight text-white drop-shadow-md md:text-3xl">
                                {selectedGenre}
                            </h2>
                            <p className="text-sm text-zinc-300 drop-shadow-sm">
                                {movies.length} {movies.length === 1 ? 'title' : 'titles'}
                            </p>
                        </div>
                    </div>
                    {!hasTitleOpen && activeMovie && (
                        <div className="w-full flex justify-end">
                            <motion.div
                                key={`info-${activeMovie.id}`}
                                layout="position"
                                layoutId={`title-${trigger}-${activeMovie.id}-info`}
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.25, ease: 'easeOut' }}
                                className="max-w-2xl px-8 drop-shadow-lg/50 lg:px-16 flex flex-col items-center justify-center"
                            >
                                {logoUrl ? (
                                    <img
                                        src={logoUrl}
                                        alt={displayMovie?.title}
                                        className="mb-3 max-h-42 max-w-lg object-contain object-left"
                                    />
                                ) : (
                                    <h1 className="mb-2 text-3xl font-semibold text-white md:text-4xl">
                                        {displayMovie?.title}
                                    </h1>
                                )}
                                <div className="flex flex-wrap items-center gap-2 text-base text-zinc-200">
                                    {activeMovieDetail?.certification && (
                                        <>
                                            <span className="rounded-sm border border-foreground bg-muted px-2 py-px text-xs font-semibold text-foreground">
                                                {activeMovieDetail.certification}
                                            </span>
                                            <span>•</span>
                                        </>
                                    )}
                                    {displayMovie?.release_date && (
                                        <span>{displayMovie.release_date.split('-')[0]}</span>
                                    )}
                                    {activeMovieDetail?.runtime ? (
                                        <span>• {activeMovieDetail.runtime} mins</span>
                                    ) : null}
                                    {activeMovieDetail?.genres && activeMovieDetail.genres.length > 0 && (
                                        <span>
                                            • {activeMovieDetail.genres
                                                .slice(0, Math.min(2, activeMovieDetail.genres.length))
                                                .map((g) => g.name)
                                                .join(' • ')}
                                        </span>
                                    )}
                                </div>
                                {activeMovieDetail?.overview && (
                                    <p className="mt-2 line-clamp-2 text-base text-zinc-100">
                                        {activeMovieDetail.overview}
                                    </p>
                                )}
                            </motion.div>
                        </div>
                    )}

                    <div className="w-full">
                        <Carousel opts={{ align: 'start', dragFree: true }} className="w-full">
                            <CarouselContent className="-ml-4 px-8 py-6 lg:px-16">
                                {movies.map((movie, idx) => (
                                    <CarouselItem
                                        key={movie.id}
                                        className={idx === 0 ? 'ml-auto basis-40 pl-4 sm:basis-44 md:basis-48 lg:basis-52' : 'basis-40 pl-4 sm:basis-44 md:basis-48 lg:basis-52'}
                                    >
                                        <MovieItem
                                            movie={movie}
                                            index={idx}
                                            from={trigger}
                                            saveScrollState={false}
                                            onHoverMovie={(m) => setFocusedMovieId(m.id)}
                                        />
                                    </CarouselItem>
                                ))}
                            </CarouselContent>
                        </Carousel>
                    </div>
                </div>
            </div>
        </FocusContext.Provider>
    )
}
