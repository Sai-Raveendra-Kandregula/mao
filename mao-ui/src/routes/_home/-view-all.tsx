import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { OverlayContainer } from '#components/mao/overlay-container'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { TitleGrid } from '#components/mao/title-grid'
import { SpatialNavigation, setFocus } from '#lib/spatial-navigation'
import { clearRouteFocus, getRouteFocus, saveRouteFocus } from '#lib/focus-memory'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useGetMoviesInfinite } from '../../api/generated/hooks/useGetMoviesInfinite'
import type { GetMoviesSortKey } from '../../api/generated/types/GetMovies'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'

const SORT_TITLES: Record<GetMoviesSortKey, string> = {
    recently_added: 'Recently Added',
    recently_released: 'Recently Released',
    rating: 'Top Rated',
    title_asc: 'Title (A-Z)',
    title_desc: 'Title (Z-A)',
}

export function ViewAllPreview({ sort }: { sort?: keyof typeof SORT_TITLES }) {
    const navigate = useNavigate()
    const { fromTrigger } = useSearch({
        from: '/_home',
    })
    const view_all_sort = sort

    const trigger = fromTrigger || `view_all_${view_all_sort || 'all'}`
    const sectionTitle = view_all_sort ? SORT_TITLES[view_all_sort] : 'All Titles'
    useDocumentTitle(sectionTitle)

    const {
        data,
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
        isLoading,
        isError,
        error,
        refetch,
    } = useGetMoviesInfinite(
        {
            query: {
                sort: view_all_sort,
                limit: 50,
            },
        },
        { query: { enabled: Boolean(view_all_sort) } }
    )

    const allMovies = useMemo<MovieSummary[]>(() => {
        return data?.pages.flatMap((page) => page) ?? []
    }, [data])

    const [focusedMovieId, setFocusedMovieId] = useState<number | null>(null)
    const [isRestored, setIsRestored] = useState(false)
    const hasRestoredRef = useRef(false)
    const hasInitializedFocusRef = useRef(false)

    useEffect(() => {
        hasInitializedFocusRef.current = false
        setFocusedMovieId(null)
    }, [view_all_sort])

    useEffect(() => {
        if (allMovies.length > 0 && !hasInitializedFocusRef.current) {
            hasInitializedFocusRef.current = true
            setFocusedMovieId(allMovies[0].id)
            const timer = setTimeout(() => {
                setFocus(`MOVIE_${trigger.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}_${allMovies[0].id}`)
            }, 50)
            return () => clearTimeout(timer)
        }
    }, [allMovies, trigger])

    useEffect(() => {
        if (hasRestoredRef.current || allMovies.length === 0) return
        const savedFocusKey = getRouteFocus(trigger)
        const targetId = focusedMovieId ?? allMovies[0]?.id
        const targetKey =
            savedFocusKey ??
            (targetId ? `MOVIE_${trigger.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}_${targetId}` : null)
        if (!targetKey) return

        const focusTimer = setTimeout(() => {
            hasRestoredRef.current = true
            SpatialNavigation.updateAllLayouts()
            if (savedFocusKey) {
                const el = document.querySelector(`[data-focus-key="${targetKey}"]`) as HTMLElement | null
                el?.scrollIntoView({ block: 'center', behavior: 'instant' })
            }
            setFocus(targetKey)
            setIsRestored(true)
        }, 50)
        const layoutTimer = setTimeout(() => {
            SpatialNavigation.updateAllLayouts()
        }, 450)
        return () => {
            clearTimeout(focusTimer)
            clearTimeout(layoutTimer)
        }
    }, [focusedMovieId, allMovies, trigger])

    const handleClose = useCallback(() => {
        clearRouteFocus(trigger)
        if (history.length > 1) {
            history.back()
        } else {
            navigate({
                to: '/',
            })
        }
    }, [navigate])

    if (!view_all_sort) {
        return null
    }

    return (
        <OverlayContainer
            focusKey="VIEW_ALL_PREVIEW"
            backFocusKey="VIEW_ALL_DIALOG_BACK"
            title={sectionTitle}
            description={!isLoading ? `${allMovies.length}${hasNextPage ? '+' : ''} ${allMovies.length === 1 ? 'title' : 'titles'}` : undefined}
            onClose={handleClose}
            className="flex flex-col animate-in fade-in duration-200"
        >
            <MaoScrollArea
                className={`min-h-0 flex-1 transition-opacity duration-200 ${isRestored ? 'opacity-100' : 'opacity-0'}`}
                contentClassName="px-8 pt-28 pb-16 lg:px-16"
            >
                <TitleGrid
                    movies={allMovies}
                    from={trigger}
                    onSelectMovie={(movie) => {
                        saveRouteFocus(
                            trigger,
                            `MOVIE_${trigger.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}_${movie.id}`
                        )
                        setFocusedMovieId(movie.id)
                        void navigate({
                            to: '/title-{$id}',
                            params: { id: String(movie.id) },
                            search: (prev) => ({ ...prev, fromTrigger: trigger }),
                        })
                    }}
                    isLoading={isLoading}
                    isError={isError}
                    error={error}
                    onRetry={refetch}
                    hasNextPage={hasNextPage}
                    isFetchingNextPage={isFetchingNextPage}
                    onLoadMore={fetchNextPage}
                    endLabel={sectionTitle}
                />
            </MaoScrollArea>
        </OverlayContainer>
    )
}
