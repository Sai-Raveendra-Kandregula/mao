import { useCallback, useMemo } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { TitleGroup } from '#components/mao/title-group'
import { useGetMoviesCount } from '../../api/generated/hooks/useGetMoviesCount'
import { useGetMoviesInfinite } from '../../api/generated/hooks/useGetMoviesInfinite'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'

export function GenrePreview() {
    const navigate = useNavigate()
    const { genre_name, fromTrigger, title_id } = useSearch({
        from: '/_home',
    })
    const selectedGenre = genre_name || ''
    const trigger = fromTrigger || 'home_genre'
    const hasTitleOpen = Boolean(title_id)

    const {
        data,
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
    } = useGetMoviesInfinite(
        {
            query: {
                genre: selectedGenre ? [selectedGenre] : undefined,
                sort: 'rating',
                limit: 50,
            },
        },
        { query: { enabled: Boolean(selectedGenre) } }
    )

    const movies = useMemo<MovieSummary[]>(() => {
        return data?.pages.flatMap((page) => page) ?? []
    }, [data])

    const { data: countData } = useGetMoviesCount(
        {
            query: {
                genre: selectedGenre ? [selectedGenre] : undefined,
            },
        },
        { query: { enabled: Boolean(selectedGenre) } }
    )

    const totalCount = countData?.total ?? movies.length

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
        />
    )
}
