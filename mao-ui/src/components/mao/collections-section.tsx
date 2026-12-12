import { memo } from 'react'
import { Layers } from 'lucide-react'
import { useNavigate } from '@tanstack/react-router'
import { saveCurrentHomeScroll } from '#lib/scroll-memory'
import { cn } from 'cn'
import type { CollectionSummary } from '../../api/generated/types/CollectionSummary'
import { useGetCollectionById } from '../../api/generated/hooks/useGetCollectionById'
import { MovieItem } from './movie-item'
import { MaoCarousel } from './perf-components/CSSCarousel'
import { FocusableCard } from './focusable-div'

interface CollectionCardProps {
    collection: CollectionSummary
    selected: boolean
    onSelect: (id: number) => void
}

const CollectionCard = memo(function CollectionCard({ collection, selected, onSelect }: CollectionCardProps) {
    const imgUrl = collection.poster_url || collection.backdrop_url

    return (
        <FocusableCard
            focusKey={`COLLECTION_CARD_${collection.id}`}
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
                        loading="lazy"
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
            <div className="mb-4 flex items-center gap-2.5">
                <Layers className="size-5 text-zinc-400" />
                <h2 className="text-2xl font-bold tracking-tight text-white">More from the {detail.name}</h2>
            </div>
            <MaoCarousel
                id={`COLLECTION_ROW_${collectionId}`}
                windowClassName='w-full'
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
    fromTrigger: string
}

export const CollectionsSection = memo(function CollectionsSection({
    collections,
    fromTrigger,
}: CollectionsSectionProps) {
    const navigate = useNavigate()

    if (!collections || collections.length === 0) return null

    const handleSelect = (id: number) => {
        saveCurrentHomeScroll(`COLLECTION_CARD_${id}`)
        navigate({
            to: '.',
            search: (prev) => ({ ...prev, collection_id: id, fromTrigger }),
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
                        {collections.map((col) => (
                            <CollectionCard
                                key={col.id}
                                collection={col}
                                selected={false}
                                onSelect={handleSelect}
                            />
                        ))}
                    </MaoCarousel>
                </div>
            </section>
    )
})
