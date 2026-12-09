import { useCallback } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { TitleGroup } from '#components/mao/title-group'
import { useGetMovies } from '../../api/generated/hooks/useGetMovies'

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
            description={`${movies.length} ${movies.length === 1 ? 'title' : 'titles'}`}
            movies={movies}
            trigger={trigger}
            hasTitleOpen={hasTitleOpen}
            onClose={handleClose}
        />
    )
}
