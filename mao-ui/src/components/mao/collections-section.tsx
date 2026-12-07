import { memo } from 'react'
import { Layers } from 'lucide-react'
import { useNavigate } from '@tanstack/react-router'
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '#components/ui/carousel'
import { FocusContext, useFocusable } from '#lib/spatial-navigation'
import { setSavedHomeScroll } from '#lib/scroll-memory'
import { FocusableCarouselItem } from './focusable-carousel-item'
import { cn } from 'cn'
import type { CollectionSummary } from '../../api/generated/types/CollectionSummary'
import { useGetCollectionById } from '../../api/generated/hooks/useGetCollectionById'
import { MovieItem } from './movie-item'

interface CollectionCardProps {
    collection: CollectionSummary
    selected: boolean
    onSelect: (id: number) => void
}

const CollectionCard = memo(function CollectionCard({ collection, selected, onSelect }: CollectionCardProps) {
    const imgUrl = collection.poster_url || collection.backdrop_url

    return (
        <FocusableCarouselItem
            focusKey={`COLLECTION_CARD_${collection.id}`}
            onEnterPress={() => onSelect(collection.id)}
            className="basis-45 pl-8 sm:basis-55 md:basis-65 lg:basis-75"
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
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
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
        </FocusableCarouselItem>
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

    const { ref: rowFocusRef, focusKey: rowFocusKey } = useFocusable({
        focusKey: `COLLECTION_ROW_${collectionId}`,
        trackChildren: true,
    })

    const movies = (detail?.movies || []).filter((m) => m.id !== excludeMovieId)
    if (!detail || movies.length === 0) return null

    return (
        <FocusContext.Provider value={rowFocusKey}>
            <div ref={rowFocusRef} className="mb-12">
            <div className="mb-4 flex items-center gap-2.5">
                <Layers className="size-5 text-zinc-400" />
                <h2 className="text-2xl font-bold tracking-tight text-white">More from the {detail.name}</h2>
            </div>
            <Carousel opts={{ align: 'start', dragFree: true }} className="w-full">
                <CarouselContent className="-ml-4 py-2">
                    {movies.map((movie, idx) => (
                        <CarouselItem key={movie.id} className="basis-36 pl-4 sm:basis-44 md:basis-48">
                            <MovieItem movie={movie} index={idx} from={fromTrigger} />
                        </CarouselItem>
                    ))}
                </CarouselContent>
                <CarouselPrevious className="-left-5 hidden border-zinc-700 bg-zinc-900/90 text-white hover:bg-zinc-800 md:flex" />
                <CarouselNext className="-right-5 hidden border-zinc-700 bg-zinc-900/90 text-white hover:bg-zinc-800 md:flex" />
            </Carousel>
            </div>
        </FocusContext.Provider>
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
    const { ref: sectionFocusRef, focusKey: sectionFocusKey } = useFocusable({
        focusKey: 'COLLECTIONS_SECTION',
        trackChildren: true,
    })

    if (!collections || collections.length === 0) return null

    const handleSelect = (id: number) => {
        const container =
            document.querySelector('[data-slot="scroll-area-viewport"]') ||
            document.getElementById('home-scroll-container') ||
            document.querySelector('main')?.parentElement
        if (container) {
            setSavedHomeScroll(container.scrollTop, `COLLECTION_CARD_${id}`)
        }
        navigate({
            to: '.',
            search: (prev) => ({ ...prev, collection_id: id, fromTrigger }),
        })
    }

    return (
        <FocusContext.Provider value={sectionFocusKey}>
            <section ref={sectionFocusRef} className="space-y-4">
                <div className="flex items-center gap-3 px-8 lg:px-16">
                    <Layers className="h-5 w-5 text-zinc-400" />
                    <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
                        Collections
                    </h2>
                </div>
                <div className="relative">
                    <Carousel opts={{ align: 'start', dragFree: true }} className="w-full">
                        <CarouselContent className="-ml-4 py-4 px-8 lg:px-16 after:block after:w-8 after:shrink-0 lg:after:w-16">
                            {collections.map((col) => (
                                <CollectionCard
                                    key={col.id}
                                    collection={col}
                                    selected={false}
                                    onSelect={handleSelect}
                                />
                            ))}
                        </CarouselContent>
                    </Carousel>
                </div>
            </section>
        </FocusContext.Provider>
    )
})
