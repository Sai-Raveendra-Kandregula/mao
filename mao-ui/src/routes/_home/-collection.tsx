import { useCallback } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { TitleGroup } from '#components/mao/title-group'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useGetCollectionById } from '../../api/generated/hooks/useGetCollectionById'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'

export function CollectionPreview({
    id,
    hasTitleOpen = false,
    onTitleSelect
} : {
    id : number
    hasTitleOpen?: boolean
    onTitleSelect ?: (m : MovieSummary) => void
}) {
    const navigate = useNavigate()
    const { fromTrigger } = useSearch({
        from: '/_home',
    })
    
    const trigger = fromTrigger || 'home_collection'

    const { data: detail } = useGetCollectionById(
        { path: { id } },
        { query: { enabled: id > 0 } }
    )
    useDocumentTitle(detail?.name || 'Collection')
    const movies = detail?.movies || []
    const totalCount = detail?.movie_count ?? movies.length

    const handleClose = useCallback(() => {
        if (history.length > 1) {
            history.back()
        }
    }, [navigate])

    if (id === 0) {
        return null
    }

    return (
        <TitleGroup
            focusKey="COLLECTION_PREVIEW"
            backFocusKey="COLLECTION_DIALOG_BACK"
            groupKey={id}
            title={detail?.name}
            description={detail ? `${totalCount} ${totalCount === 1 ? 'title' : 'titles'}` : undefined}
            movies={movies}
            trigger={trigger}
            hasTitleOpen={hasTitleOpen}
            fallbackBackdropUrl={detail?.backdrop_url || detail?.poster_url || undefined}
            onClose={handleClose}
            onTitleSelect={onTitleSelect}
        />
    )
}
