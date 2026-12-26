import { useCallback, useMemo } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { TitleGroup } from '#components/mao/title-group'
import { useDocumentTitle } from '#hooks/use-document-title'
import { getMovies } from '../../api/generated/clients/getMovies'
import { getMoviesInfiniteQueryKey } from '../../api/generated/hooks/useGetMoviesInfinite'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'

export function GenrePreview({ genre_name, hasTitleOpen = false }: {
    genre_name: string
    hasTitleOpen?: boolean
}) {
    const navigate = useNavigate({
        from: '/genre-{$genre_name}'
    })
    const { fromTrigger } = useSearch({
        from: '/_home',
    })
    const selectedGenre = genre_name
    useDocumentTitle(selectedGenre || 'Genre')
    const trigger = fromTrigger || 'home_genre'

    const queryParams = useMemo(
        () => ({
            genre: selectedGenre ? [selectedGenre] : undefined,
            sort: 'rating' as const,
            limit: 50,
        }),
        [selectedGenre]
    )

    const {
        data,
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
        enabled: Boolean(selectedGenre),
    })

    const movies = useMemo<MovieSummary[]>(() => {
        return data?.pages.flatMap((page) => page.items) ?? []
    }, [data])

    const totalCount = data?.pages[0]?.total ?? movies.length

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

    if (!selectedGenre) {
        return null
    }

    return (
        <TitleGroup
            focusKey="GENRE_PREVIEW"
            backFocusKey="GENRE_DIALOG_BACK"
            groupKey={selectedGenre}
            title={selectedGenre}
            description={`${totalCount} ${totalCount === 1 ? 'title' : 'titles'}`}
            movies={movies}
            trigger={trigger}
            hasTitleOpen={hasTitleOpen}
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            onLoadMore={fetchNextPage}
            onClose={handleClose}
            onTitleSelect={(m) => {
                navigate({
                    to: "/genre-{$genre_name}/title-{$id}",
                    params: {
                        id: `${m.id}`
                    }
                })
            }}
        />
    )
}
