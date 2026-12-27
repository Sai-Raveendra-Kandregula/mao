import { useCallback } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Layers } from 'lucide-react'
import { CollectionCard } from '#components/mao/collections-section'
import { OverlayContainer } from '#components/mao/overlay-container'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useListCollections } from '../../api/generated/hooks/useListCollections'

export function CollectionsAllPreview() {
    useDocumentTitle('Collections')
    const navigate = useNavigate({
        from: '/all-collections'
    })

    const { data: collections = [], isLoading } = useListCollections()

    const handleClose = useCallback(() => {
        if (history.length > 1) {
            history.back()
        }
    }, [navigate])

    const handleSelect = (id: number) => {
        void navigate({
            to: '/collection-{$col_id}',
            params: {
                col_id: `${id}`,
            },
        })
    }

    return (
        <OverlayContainer
            focusKey="COLLECTIONS_ALL_PREVIEW"
            backFocusKey="COLLECTIONS_ALL_DIALOG_BACK"
            title="Collections"
            description={!isLoading ? `${collections.length} ${collections.length === 1 ? 'collection' : 'collections'}` : undefined}
            // isDialogActive={!hasNestedOverlay}
            onClose={handleClose}
            className="flex flex-col animate-in fade-in duration-200"
        >
            <MaoScrollArea id="all-collections-scroll" className="min-h-0 flex-1" contentClassName="px-8 pt-28 pb-16 lg:px-16">
                {isLoading ? (
                    <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 md:grid-cols-4 md:gap-8 lg:grid-cols-5 xl:grid-cols-6">
                        {Array.from({ length: 12 }).map((_, i) => (
                            <div
                                key={i}
                                className="aspect-2/3 w-full animate-pulse rounded-xl border border-zinc-800/80 bg-zinc-900/50"
                            />
                        ))}
                    </div>
                ) : collections.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-24 text-center">
                        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/60 text-zinc-500">
                            <Layers className="h-8 w-8" />
                        </div>
                        <h2 className="mt-4 text-xl font-bold text-white">No collections found</h2>
                    </div>
                ) : (
                    <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 md:grid-cols-4 md:gap-8 lg:grid-cols-5 xl:grid-cols-6">
                        {collections.map((col) => (
                            <CollectionCard
                                key={col.id}
                                collection={col}
                                selected={false}
                                focusKeyPrefix="ALL_COLLECTION_CARD_"
                                onSelect={handleSelect}
                            />
                        ))}
                    </div>
                )}
            </MaoScrollArea>
        </OverlayContainer>
    )
}
