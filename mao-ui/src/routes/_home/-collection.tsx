import { useCallback } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { TitleGroup } from '#components/mao/title-group'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useGetCollectionById } from '../../api/generated/hooks/useGetCollectionById'

export function CollectionPreview() {
    const navigate = useNavigate()
    const { collection_id, fromTrigger, title_id } = useSearch({
        from: '/_home',
    })
    const id = collection_id || 0
    const trigger = fromTrigger || 'home_collection'
    const hasTitleOpen = Boolean(title_id)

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
        } else {
            navigate({
                to: '.',
                search: (prev) => ({ ...prev, collection_id: undefined }),
            })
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
        />
    )
}
