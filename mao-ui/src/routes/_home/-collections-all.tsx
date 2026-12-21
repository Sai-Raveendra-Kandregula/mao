import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Layers } from 'lucide-react'
import { CollectionCard } from '#components/mao/collections-section'
import { OverlayContainer } from '#components/mao/overlay-container'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { SpatialNavigation, setFocus } from '#lib/spatial-navigation'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useListCollections } from '../../api/generated/hooks/useListCollections'

export function CollectionsAllPreview() {
    useDocumentTitle('Collections')
    const navigate = useNavigate()
    const { collections_all, collection_id, title_id } = useSearch({
        from: '/_home',
    })
    const hasNestedOverlay = Boolean(collection_id) || Boolean(title_id)

    const { data: collections = [], isLoading } = useListCollections({
        query: { enabled: Boolean(collections_all) },
    })

    const [focusedCollectionId, setFocusedCollectionId] = useState<number | null>(null)
    const hasInitializedFocusRef = useRef(false)

    useEffect(() => {
        if (!collections_all) {
            hasInitializedFocusRef.current = false
            setFocusedCollectionId(null)
        }
    }, [collections_all])

    useEffect(() => {
        if (collections_all && !isLoading && collections.length > 0 && !hasInitializedFocusRef.current) {
            const targetId = focusedCollectionId ?? collections[0].id
            const timer = setTimeout(() => {
                hasInitializedFocusRef.current = true
                SpatialNavigation.updateAllLayouts()
                void setFocus(`ALL_COLLECTION_CARD_${targetId}`)
            }, 60)
            return () => clearTimeout(timer)
        }
    }, [collections_all, isLoading, collections, focusedCollectionId])

    const prevNestedRef = useRef(hasNestedOverlay)
    useEffect(() => {
        const wasNested = prevNestedRef.current
        prevNestedRef.current = hasNestedOverlay
        const targetId = focusedCollectionId ?? collections[0]?.id
        if (wasNested && !hasNestedOverlay && targetId) {
            const t1 = setTimeout(() => {
                SpatialNavigation.updateAllLayouts()
                void setFocus(`ALL_COLLECTION_CARD_${targetId}`)
            }, 50)
            const t2 = setTimeout(() => {
                SpatialNavigation.updateAllLayouts()
            }, 450)
            return () => {
                clearTimeout(t1)
                clearTimeout(t2)
            }
        }
    }, [hasNestedOverlay, focusedCollectionId, collections])

    const handleClose = useCallback(() => {
        if (history.length > 1) {
            history.back()
        } else {
            void navigate({
                to: '.',
                search: (prev) => ({ ...prev, collections_all: undefined }),
            })
        }
    }, [navigate])

    if (!collections_all) {
        return null
    }

    const handleSelect = (id: number) => {
        setFocusedCollectionId(id)
        void navigate({
            to: '.',
            search: (prev) => ({
                ...prev,
                collection_id: id,
                fromTrigger: 'home_collections_all',
            }),
        })
    }

    return (
        <OverlayContainer
            focusKey="COLLECTIONS_ALL_PREVIEW"
            backFocusKey="COLLECTIONS_ALL_DIALOG_BACK"
            title="Collections"
            description={!isLoading ? `${collections.length} ${collections.length === 1 ? 'collection' : 'collections'}` : undefined}
            isDialogActive={!hasNestedOverlay}
            onClose={handleClose}
            className="flex flex-col animate-in fade-in duration-200"
        >
            <MaoScrollArea className="min-h-0 flex-1" contentClassName="px-8 pt-28 pb-16 lg:px-16">
                {isLoading ? (
                    <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 md:grid-cols-4 md:gap-8 lg:grid-cols-5 xl:grid-cols-6">
                        {Array.from({ length: 12 }).map((_, i) => (
                            <div
                                key={i}
                                className="aspect-2/3 w-full animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50"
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
