import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { OverlayContainer } from '#components/mao/overlay-container'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { TitleGrid } from '#components/mao/title-grid'
import { SpatialNavigation, setFocus } from '#lib/spatial-navigation'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useGetMoviesInfinite } from '../../api/generated/hooks/useGetMoviesInfinite'
import type { GetMoviesSortKey } from '../../api/generated/types/GetMovies'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'

const SORT_TITLES: Record<GetMoviesSortKey, string> = {
    recently_added: 'Recently Added',
    recently_released: 'Recently Released',
    rating: 'Top Rated',
    title_asc: 'Title (A–Z)',
    title_desc: 'Title (Z–A)',
}

export function ViewAllPreview() {
    const navigate = useNavigate()
    const { view_all_sort, fromTrigger, title_id } = useSearch({
        from: '/_home',
    })
    const hasTitleOpen = Boolean(title_id)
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

    const prevTitleOpenRef = useRef(hasTitleOpen)
    useEffect(() => {
        const wasTitleOpen = prevTitleOpenRef.current
        prevTitleOpenRef.current = hasTitleOpen
        const targetId = focusedMovieId ?? allMovies[0]?.id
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
    }, [hasTitleOpen, focusedMovieId, allMovies, trigger])

    const handleClose = useCallback(() => {
        if (history.length > 1) {
            history.back()
        } else {
            navigate({
                to: '.',
                search: (prev) => ({ ...prev, view_all_sort: undefined }),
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
            isDialogActive={!hasTitleOpen}
            onClose={handleClose}
            className="flex flex-col animate-in fade-in duration-200"
        >
            <MaoScrollArea className="min-h-0 flex-1" contentClassName="px-8 pt-28 pb-16 lg:px-16">
                <TitleGrid
                    movies={allMovies}
                    from={trigger}
                    isLoading={isLoading}
                    isError={isError}
                    error={error}
                    onRetry={refetch}
                    hasNextPage={hasNextPage}
                    isFetchingNextPage={isFetchingNextPage}
                    onLoadMore={fetchNextPage}
                    endLabel={sectionTitle}
                    onHoverMovie={(movie) => setFocusedMovieId(movie.id)}
                />
            </MaoScrollArea>
        </OverlayContainer>
    )
}
