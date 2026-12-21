import { memo, useEffect, useMemo } from 'react'
import { ChevronRight, Layers } from 'lucide-react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { isWebOS } from '#lib/platform'
import { saveCurrentHomeScroll } from '#lib/scroll-memory'
import { getCachedImageUrl } from '#lib/image-cache'
import { cn } from 'cn'
import type { CollectionSummary } from '../../api/generated/types/CollectionSummary'
import { getCollectionByIdQueryOptions, useGetCollectionById } from '../../api/generated/hooks/useGetCollectionById'
import { getMovieByIdQueryOptions } from '../../api/generated/hooks/useGetMovieById'
import { MovieItem } from './movie-item'
import { MaoCarousel } from './perf-components/CSSCarousel'
import { FocusableCard } from './focusable-div'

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
    const imgUrl = getCachedImageUrl(collection.poster_url || collection.backdrop_url)

    useEffect(() => {
        // Defer collection detail prefetch slightly so poster <img> requests get priority on mount
        const timer = setTimeout(() => {
            void queryClient
                .query(getCollectionByIdQueryOptions({ path: { id: collection.id } }))
                .then((detail) => {
                    const firstMovieId = detail?.movies?.[0]?.id
                    if (firstMovieId) {
                        void queryClient.query(getMovieByIdQueryOptions({ path: { id: firstMovieId } }))
                    }
                })
                .catch(() => {})
        }, 150)
        return () => clearTimeout(timer)
    }, [queryClient, collection.id])

    return (
        <FocusableCard
            focusKey={`${focusKeyPrefix}${collection.id}`}
            onEnterPress={() => onSelect(collection.id)}
        >
            <div
                className={cn(
                    'relative aspect-2/3 w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900 shadow-sm',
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
                        decoding="sync"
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
                <h2 className="text-2xl font-bold tracking-tight text-white">More from the {detail.name}</h2>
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
                    'relative aspect-2/3 w-full overflow-hidden rounded-2xl border-2 border-dashed border-zinc-800 bg-zinc-900/40 p-4',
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
    const navigate = useNavigate()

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
            to: '.',
            search: (prev) => ({ ...prev, collection_id: id, fromTrigger }),
        })
    }

    const handleOpenAll = () => {
        saveCurrentHomeScroll('VIEW_MORE_COLLECTIONS')
        navigate({
            to: '.',
            search: (prev) => ({
                ...prev,
                collections_all: true,
                fromTrigger: 'home_collections_all',
            }),
        })
    }

    return (
            <section className="space-y-4">
                <div className="flex items-center gap-3 px-8 lg:px-16">
                    {!isWebOS() && hasMore ? (
                        <Link
                            to="."
                            search={(prev) => ({
                                ...prev,
                                collections_all: true,
                                fromTrigger: 'home_collections_all',
                            })}
                            onClick={() => {
                                saveCurrentHomeScroll('VIEW_MORE_COLLECTIONS')
                            }}
                            className="group inline-flex items-center gap-2.5 text-white transition-colors hover:text-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-lg pr-2 py-0.5 cursor-pointer"
                        >
                            <Layers className="h-5 w-5 text-zinc-400 group-hover:text-amber-400 transition-colors" />
                            <h2 className="text-xl font-bold tracking-tight md:text-2xl">
                                Collections
                            </h2>
                            <ChevronRight className="h-5 w-5 text-zinc-400 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-amber-400" />
                        </Link>
                    ) : (
                        <>
                            <Layers className="h-5 w-5 text-zinc-400" />
                            <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
                                Collections
                            </h2>
                        </>
                    )}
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
