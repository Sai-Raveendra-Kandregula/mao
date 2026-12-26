import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { motion } from 'motion/react'
import { Calendar, Film, MapPin, User } from 'lucide-react'
import { cn } from 'cn'
import { OverlayContainer } from '#components/mao/overlay-container'
import { useDocumentTitle } from '#hooks/use-document-title'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { TitleGrid } from '#components/mao/title-grid'
import {
    FocusContext,
    SpatialNavigation,
    doesFocusableExist,
    setFocus,
    useFocusable,
} from '#lib/spatial-navigation'
import { getMovies } from '../../api/generated/clients/getMovies'
import { getMoviesInfiniteQueryKey } from '../../api/generated/hooks/useGetMoviesInfinite'
import { useGetPersonById } from '../../api/generated/hooks/useGetPersonById'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'

function formatPersonDates(birthday?: string | null, deathday?: string | null): string | null {
    if (!birthday) return null
    const birthYear = birthday.slice(0, 4)
    if (deathday) {
        return `${birthYear} – ${deathday.slice(0, 4)}`
    }
    return `Born ${birthday}`
}

export function PersonPreview({ id }: { id: number }) {
    const navigate = useNavigate()
    const { fromTrigger } = useSearch({
        from: '/_home',
    })
    const personId = id
    const trigger = fromTrigger || `person_${personId}`
    const hasTitleOpen = false
    const lastFocusedMovieKeyRef = useRef<string | null>(null)
    const hasInitializedFocusRef = useRef(false)
    const bioScrollRef = useRef<HTMLDivElement>(null)
    const [isBioOverflowing, setIsBioOverflowing] = useState(false)

    const {
        data: person,
        isLoading: isPersonLoading,
    } = useGetPersonById(
        { path: { id: personId } },
        {
            query: {
                enabled: Boolean(personId),
                staleTime: 5 * 60 * 1000,
            },
        }
    )
    useDocumentTitle(person?.name || 'Person')

    const queryParams = useMemo(
        () => ({
            person_id: personId || undefined,
            sort: 'recently_released' as const,
            limit: 50,
        }),
        [personId]
    )

    const {
        data: moviesData,
        isLoading: isMoviesLoading,
        isError,
        error,
        refetch,
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
    } = useInfiniteQuery({
        queryKey: getMoviesInfiniteQueryKey({ query: queryParams }),
        queryFn: async ({ pageParam, signal }) => {
            const res = await getMovies({
                query: { ...queryParams, offset: pageParam },
                signal,
                throwOnError: true,
            })
            const totalHeader = res.headers.get('X-Total-Count')
            const total = totalHeader ? Number.parseInt(totalHeader, 10) : undefined
            return {
                items: res.data,
                total: Number.isFinite(total) ? total : undefined,
            }
        },
        initialPageParam: 0,
        getNextPageParam: (lastPage, allPages) => {
            if (lastPage.items.length < 50) return undefined
            return allPages.reduce((acc, p) => acc + p.items.length, 0)
        },
        enabled: Boolean(personId),
    })

    const movies = useMemo<MovieSummary[]>(() => {
        return moviesData?.pages.flatMap((page) => page.items) ?? []
    }, [moviesData])

    const totalCount = moviesData?.pages[0]?.total ?? movies.length

    const { ref: resultsRef, focusKey: resultsFocusKey } = useFocusable({
        focusKey: 'PERSON_RESULTS',
        trackChildren: true,
        saveLastFocusedChild: true,
        focusable: !hasTitleOpen && movies.length > 0,
    })

    const { ref: bioFocusRef, focused: bioFocused } = useFocusable({
        focusKey: 'PERSON_BIO',
        focusable: !hasTitleOpen && isBioOverflowing,
        onArrowPress: (direction) => {
            const el = bioScrollRef.current
            if (direction === 'down') {
                if (el && el.scrollTop + el.clientHeight < el.scrollHeight - 2) {
                    el.scrollBy({ top: 140, behavior: 'smooth' })
                }
                return false
            }
            if (direction === 'up') {
                if (el && el.scrollTop > 2) {
                    el.scrollBy({ top: -140, behavior: 'smooth' })
                    return false
                }
                if (doesFocusableExist('PERSON_DIALOG_BACK')) {
                    void setFocus('PERSON_DIALOG_BACK')
                }
                return false
            }
            if (direction === 'right') {
                if (movies.length > 0 && doesFocusableExist('PERSON_RESULTS')) {
                    void setFocus('PERSON_RESULTS')
                }
                return false
            }
            if (direction === 'left') {
                return false
            }
            return true
        },
    })

    useEffect(() => {
        const el = bioScrollRef.current
        if (!el) {
            setIsBioOverflowing(false)
            return
        }
        const check = () => {
            setIsBioOverflowing(el.scrollHeight > el.clientHeight + 4)
        }
        check()
        const ro = new ResizeObserver(check)
        ro.observe(el)
        return () => ro.disconnect()
    }, [person?.biography, isPersonLoading])

    useEffect(() => {
        hasInitializedFocusRef.current = false
        lastFocusedMovieKeyRef.current = null
    }, [personId])

    useEffect(() => {
        if (hasTitleOpen || isMoviesLoading || hasInitializedFocusRef.current) return
        hasInitializedFocusRef.current = true
        const timer = setTimeout(() => {
            void SpatialNavigation.updateAllLayouts()
            if (movies.length > 0) {
                const firstKey = `MOVIE_${trigger.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}_${movies[0].id}`
                if (doesFocusableExist(firstKey)) {
                    void setFocus(firstKey)
                    return
                }
                if (doesFocusableExist('PERSON_RESULTS')) {
                    void setFocus('PERSON_RESULTS')
                    return
                }
            }
            if (doesFocusableExist('PERSON_DIALOG_BACK')) {
                void setFocus('PERSON_DIALOG_BACK')
            }
        }, 60)
        return () => clearTimeout(timer)
    }, [hasTitleOpen, isMoviesLoading, movies, trigger])

    const prevTitleOpenRef = useRef(hasTitleOpen)
    useEffect(() => {
        const wasTitleOpen = prevTitleOpenRef.current
        prevTitleOpenRef.current = hasTitleOpen
        if (wasTitleOpen && !hasTitleOpen) {
            const timer = setTimeout(() => {
                void SpatialNavigation.updateAllLayouts()
                const saved = lastFocusedMovieKeyRef.current
                if (saved && doesFocusableExist(saved)) {
                    void setFocus(saved)
                } else if (doesFocusableExist('PERSON_RESULTS')) {
                    void setFocus('PERSON_RESULTS')
                } else if (doesFocusableExist('PERSON_DIALOG_BACK')) {
                    void setFocus('PERSON_DIALOG_BACK')
                }
            }, 60)
            return () => clearTimeout(timer)
        }
    }, [hasTitleOpen])

    const handleClose = useCallback(() => {
        if (history.length > 1) {
            history.back()
        } else {
            void navigate({
                to: '/',
            })
        }
    }, [navigate])

    if (!personId) {
        return null
    }

    const datesLabel = formatPersonDates(person?.birthday, person?.deathday)

    const emptyState = (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-800/70 bg-zinc-950/60 px-6 py-16 text-center">
            <Film className="mb-3 h-10 w-10 text-zinc-500" />
            <h3 className="text-lg font-semibold text-white">No titles found</h3>
            <p className="mt-1 max-w-md text-sm text-zinc-400">
                No movies in your library are linked to this person yet.
            </p>
        </div>
    )

    return (
        <OverlayContainer
            focusKey="PERSON_PREVIEW"
            backFocusKey="PERSON_DIALOG_BACK"
            isDialogActive={!hasTitleOpen}
            onClose={handleClose}
            onBackArrowPress={(direction) => {
                if ((direction === 'right' || direction === 'down') && movies.length > 0 && doesFocusableExist('PERSON_RESULTS')) {
                    void setFocus('PERSON_RESULTS')
                    return false
                }
                return true
            }}
        >
            <div className="flex h-full w-full flex-col gap-8 px-8 pt-24 pb-8 lg:flex-row lg:px-16">
                {/* Left Sidebar: Fixed 60vh height, vertically centered */}
                <aside className="flex w-full shrink-0 items-center lg:w-96 xl:w-[26rem]">
                    <div className="flex h-[60vh] w-full flex-col overflow-hidden rounded-2xl border border-zinc-800/70 bg-zinc-950/70 p-6">
                        {isPersonLoading ? (
                            <div className="flex h-full animate-pulse flex-col">
                                <div className="flex gap-4">
                                    <div className="aspect-2/3 w-32 shrink-0 rounded-xl bg-zinc-800/80" />
                                    <div className="flex flex-1 flex-col justify-center gap-2.5">
                                        <div className="h-6 w-4/5 rounded bg-zinc-800/80" />
                                        <div className="h-4 w-1/2 rounded bg-zinc-800/60" />
                                        <div className="h-3.5 w-3/4 rounded bg-zinc-800/50" />
                                    </div>
                                </div>
                                <div className="mt-6 space-y-2.5">
                                    <div className="h-3 w-20 rounded bg-zinc-800/60" />
                                    <div className="h-3.5 w-full rounded bg-zinc-800/50" />
                                    <div className="h-3.5 w-11/12 rounded bg-zinc-800/50" />
                                    <div className="h-3.5 w-4/5 rounded bg-zinc-800/50" />
                                    <div className="h-3.5 w-5/6 rounded bg-zinc-800/50" />
                                </div>
                            </div>
                        ) : (
                            <motion.div
                                key={person?.id ?? personId}
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                transition={{ duration: 0.25, ease: 'easeOut' }}
                                className="flex h-full min-h-0 flex-col"
                            >
                                <div className="flex shrink-0 gap-4">
                                    <div className="aspect-2/3 w-32 shrink-0 overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900 shadow-md">
                                        {person?.profile_url ? (
                                            <img
                                                src={person.profile_url}
                                                alt={person.name}
                                                className="h-full w-full object-cover"
                                            />
                                        ) : (
                                            <div className="flex h-full w-full items-center justify-center text-zinc-600">
                                                <User className="h-9 w-9 stroke-1" />
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex min-w-0 flex-1 flex-col justify-center">
                                        <h1 className="line-clamp-2 text-2xl font-bold tracking-tight text-white">
                                            {person?.name ?? 'Unknown'}
                                        </h1>
                                        {person?.known_for_department && (
                                            <span className="mt-2 w-fit rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-0.5 text-xs font-medium text-zinc-300">
                                                Best known for {person.known_for_department}
                                            </span>
                                        )}
                                        {datesLabel && (
                                            <div className="mt-2.5 flex items-center gap-1.5 text-xs text-zinc-400">
                                                <Calendar className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                                                <span className="truncate">{datesLabel}</span>
                                            </div>
                                        )}
                                        {person?.place_of_birth && (
                                            <div className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
                                                <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                                                <span className="line-clamp-1">{person.place_of_birth}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div
                                    ref={bioFocusRef}
                                    className={cn(
                                        'mt-5 flex min-h-0 flex-1 flex-col rounded-xl border border-transparent border-t-zinc-800/70 p-3 pt-4 transition-colors',
                                        bioFocused && 'border-white/80 bg-zinc-900/60 ring-2 ring-white/40'
                                    )}
                                >
                                    <div className="mb-2 flex shrink-0 items-center justify-between">
                                        <span className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                            Biography
                                        </span>
                                        {isBioOverflowing && (
                                            <span className="text-[11px] font-medium text-zinc-500">
                                                {bioFocused ? '↑↓ Scroll · → Titles' : '← Focus to scroll'}
                                            </span>
                                        )}
                                    </div>
                                    <div
                                        ref={bioScrollRef}
                                        className="min-h-0 flex-1 overflow-y-auto pr-1 text-sm leading-relaxed text-zinc-300 [scrollbar-width:none] lg:text-[15px] [&::-webkit-scrollbar]:hidden"
                                    >
                                        {person?.biography ? (
                                            <p className="whitespace-pre-line">{person.biography}</p>
                                        ) : (
                                            <p className="text-zinc-500">No biography available.</p>
                                        )}
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </div>
                </aside>

                {/* Right Results Panel: TitleGrid wrapped inside MaoScrollArea */}
                <FocusContext.Provider value={resultsFocusKey}>
                    <section ref={resultsRef} className="flex min-h-0 flex-1 flex-col">
                        {!isMoviesLoading && (
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                transition={{ duration: 0.25, ease: 'easeOut' }}
                                className="mb-3 flex items-center justify-between px-1 text-sm text-zinc-400"
                            >
                                <span>
                                    {totalCount} {totalCount === 1 ? 'title' : 'titles'} in library
                                </span>
                            </motion.div>
                        )}
                        <MaoScrollArea
                            id="person-results-scroll"
                            className="h-full min-h-0 flex-1"
                            contentClassName="p-4 pb-20"
                        >
                            {isMoviesLoading ? (
                                <TitleGrid
                                    movies={[]}
                                    from={trigger}
                                    linkTo="."
                                    isLoading={true}
                                />
                            ) : (
                                <motion.div
                                    key={`person-movies-${personId}`}
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    transition={{ duration: 0.25, ease: 'easeOut' }}
                                >
                                    <TitleGrid
                                        movies={movies}
                                        from={trigger}
                                        linkTo="."
                                        onSelectMovie={(movie) => {
                                            void navigate({
                                                to: '/title-{$id}',
                                                params: { id: String(movie.id) },
                                                search: (prev) => ({ ...prev, fromTrigger: trigger }),
                                            })
                                        }}
                                        onHoverMovie={(movie) => {
                                            lastFocusedMovieKeyRef.current = `MOVIE_${trigger.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}_${movie.id}`
                                        }}
                                        isLoading={false}
                                        isError={isError}
                                        error={error}
                                        onRetry={refetch}
                                        hasNextPage={hasNextPage}
                                        isFetchingNextPage={isFetchingNextPage}
                                        onLoadMore={fetchNextPage}
                                        emptyState={emptyState}
                                        endLabel="End of titles"
                                    />
                                </motion.div>
                            )}
                        </MaoScrollArea>
                    </section>
                </FocusContext.Provider>
            </div>
        </OverlayContainer>
    )
}
