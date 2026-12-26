import { memo, useEffect, useMemo } from 'react'
import { ChevronRight, Layers } from 'lucide-react'
import { useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { saveCurrentHomeScroll } from '#lib/scroll-memory'
import { getCachedImageUrl, preloadImages } from '#lib/image-cache'
import { cn } from 'cn'
import type { CollectionSummary } from '../../api/generated/types/CollectionSummary'
import { getCollectionByIdQueryOptions, useGetCollectionById } from '../../api/generated/hooks/useGetCollectionById'
import { getMovieByIdQueryOptions } from '../../api/generated/hooks/useGetMovieById'
import { MovieItem } from './movie-item'
import { MaoCarousel } from './perf-components/CSSCarousel'
import { FocusableCard } from './focusable-div'
import { useFocusDrilldownContext } from '#components/focus-drill-down-context'

const MAX_HOME_COLLECTIONS = 25

interface CollectionCardProps {
    collection: CollectionSummary
    selected: boolean
    focusKeyPrefix?: string
    onSelect: (id: number) => void
}

export const CollectionCard = memo(function CollectionCard({
    collection,
    selected,
    focusKeyPrefix = 'COLLECTION_CARD_',
    onSelect,
}: CollectionCardProps) {
    const queryClient = useQueryClient()
    const rawImgUrl = collection.poster_url || collection.backdrop_url
    const imgUrl = getCachedImageUrl(rawImgUrl)

    const fk = `${focusKeyPrefix}${collection.id}`
    const focusDDCtx = useFocusDrilldownContext()

    useEffect(() => {
        if (!rawImgUrl && !collection.backdrop_url) return
        let idleId: number | undefined
        const timer = setTimeout(() => {
            const urls = [rawImgUrl, collection.backdrop_url]
            if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
                idleId = window.requestIdleCallback(() => preloadImages(urls))
            } else {
                preloadImages(urls)
            }
        }, 2000)
        return () => {
            clearTimeout(timer)
            if (idleId !== undefined && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
                window.cancelIdleCallback(idleId)
            }
        }
    }, [rawImgUrl, collection.backdrop_url])

    const prefetchCollection = () => {
        preloadImages([rawImgUrl, collection.backdrop_url], { priority: 'high' })
        void queryClient
            .query(getCollectionByIdQueryOptions({ path: { id: collection.id } }))
            .then((detail) => {
                const firstMovieId = detail?.movies?.[0]?.id
                if (firstMovieId) {
                    void queryClient.query(getMovieByIdQueryOptions({ path: { id: firstMovieId } }))
                }
            })
            .catch(() => { })
    }

    return (
        <FocusableCard
            focusKey={fk}
            onEnterPress={() => {
                focusDDCtx?.setPreNavigationFocusKey(fk)
                onSelect(collection.id)
            }}
        >
            <div
                className={cn(
                    'relative aspect-2/3 w-full overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900 shadow-sm',
                    selected && 'border-4 border-white',
                    'group-data-[focused=true]:border-4 group-data-[focused=true]:border-white',
                    'group-hover:border-4 group-hover:border-white'
                )}
            >
                {imgUrl ? (
                    <img
                        src={imgUrl}
                        alt={collection.name}
                        loading="eager"
                        decoding="async"
                        className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                ) : (
                    <div className="absolute inset-0 flex h-full w-full items-center justify-center text-zinc-600">
                        <Layers className="size-10" />
                    </div>
                )}
            </div>
            <div className="mt-2.5 px-1">
                <p className="truncate text-sm font-semibold text-white group-hover:text-white">
                    {collection.name}
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                    {collection.movie_count} {collection.movie_count === 1 ? 'title' : 'titles'}
                </p>
            </div>
        </FocusableCard>
    )
})

interface CollectionMoviesRowProps {
    collectionId: number
    fromTrigger: string
    excludeMovieId?: number
}

export const CollectionMoviesRow = memo(function CollectionMoviesRow({
    collectionId,
    fromTrigger,
    excludeMovieId,
}: CollectionMoviesRowProps) {
    const { data: detail } = useGetCollectionById(
        { path: { id: collectionId } },
        { query: { enabled: collectionId > 0 } }
    )

    const movies = (detail?.movies || []).filter((m) => m.id !== excludeMovieId)

    if (!detail || movies.length === 0) return null

    return (
        <div className="mb-12">
            <div className="mb-4 flex items-center gap-2.5 px-8 lg:px-16">
                <Layers className="size-5 text-zinc-400" />
                <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">More from the {detail.name}</h2>
            </div>
            <MaoCarousel
                id={`COLLECTION_ROW_${collectionId}`}
                windowClassName='w-full mx-0 px-8 lg:px-16'
            >
                {movies.map((movie, idx) => (
                    <MovieItem key={movie.id} movie={movie} index={idx} from={fromTrigger} />
                ))}
            </MaoCarousel>
        </div>
    )
})

interface CollectionsSectionProps {
    collections: CollectionSummary[]
    hasMore?: boolean
    fromTrigger: string
}

function ViewAllCollectionsCard({ onOpen }: { onOpen: () => void }) {
    return (
        <FocusableCard
            focusKey="VIEW_MORE_COLLECTIONS"
            onEnterPress={onOpen}
        >
            <div
                className={cn(
                    'relative aspect-2/3 w-full overflow-hidden rounded-xl border-2 border-dashed border-zinc-800 bg-zinc-900/40 p-4',
                    'flex flex-col items-center justify-center text-center gap-3 transition-colors duration-150',
                    'group-data-[focused=true]:border-4 group-data-[focused=true]:border-solid group-data-[focused=true]:border-white',
                    'group-hover:border-4 group-hover:border-solid group-hover:border-white',
                )}
            >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-400/10 text-amber-400 transition-transform duration-150 group-hover:scale-110 group-hover:bg-amber-400 group-hover:text-black">
                    <ChevronRight className="h-6 w-6" />
                </div>
                <div>
                    <span className="block text-sm font-semibold text-white group-hover:text-amber-400 transition-colors">
                        View All
                    </span>
                </div>
            </div>
        </FocusableCard>
    )
}

export const CollectionsSection = memo(function CollectionsSection({
    collections,
    hasMore: externalHasMore,
    fromTrigger,
}: CollectionsSectionProps) {
    const navigate = useNavigate({
        from: '/'
    })

    const displayedCollections = useMemo(() => {
        if (!collections || collections.length === 0) return []
        const shuffled = [...collections]
        for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
                ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
        }
        return shuffled.slice(0, MAX_HOME_COLLECTIONS)
    }, [collections])

    if (!collections || collections.length === 0) return null

    const hasMore = externalHasMore ?? collections.length > MAX_HOME_COLLECTIONS

    const handleSelect = (id: number) => {
        saveCurrentHomeScroll(`COLLECTION_CARD_${id}`)
        navigate({
            to: "/collection-{$id}",
            params: {
                id: `${id}`
            },
            search: (prev) => ({ ...prev, fromTrigger }),
        })
    }

    const handleOpenAll = () => {
        saveCurrentHomeScroll('VIEW_MORE_COLLECTIONS')
        navigate({
            to: "/all-collections"
        })
    }

    return (
        <section className="space-y-4">
            <div className="flex items-center gap-3 px-8 lg:px-16">
                <Layers className="h-5 w-5 text-zinc-400" />
                <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
                    Collections
                </h2>
            </div>
            <div className="relative">
                <MaoCarousel
                    id={`COLLECTIONS_SECTION`}
                    windowClassName='w-full mx-0 px-8 lg:px-16'
                >
                    {displayedCollections.map((col) => (
                        <CollectionCard
                            key={col.id}
                            collection={col}
                            selected={false}
                            onSelect={handleSelect}
                        />
                    ))}
                    {hasMore && <ViewAllCollectionsCard onOpen={handleOpenAll} />}
                </MaoCarousel>
            </div>
        </section>
    )
})
