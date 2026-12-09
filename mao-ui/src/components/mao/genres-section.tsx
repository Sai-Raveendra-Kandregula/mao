import { memo } from 'react'
import {
    Camera,
    Compass,
    Crosshair,
    Drama,
    Eye,
    Film,
    Flame,
    Ghost,
    Heart,
    Landmark,
    Laugh,
    Music,
    Rocket,
    Shield,
    Siren,
    Sparkles,
    Sun,
    Tv,
    Users,
    WandSparkles,
    type LucideIcon,
} from 'lucide-react'
import { useNavigate } from '@tanstack/react-router'
import { Carousel, CarouselContent } from '#components/ui/carousel'
import { FocusContext, useFocusable } from '#lib/spatial-navigation'
import { setSavedHomeScroll } from '#lib/scroll-memory'
import { FocusableCarouselItem } from './focusable-carousel-item'
import { cn } from 'cn'

const GENRE_GRADIENTS = [
    'from-amber-500/20 via-zinc-900 to-zinc-950',
    'from-sky-500/20 via-zinc-900 to-zinc-950',
    'from-emerald-500/20 via-zinc-900 to-zinc-950',
    'from-rose-500/20 via-zinc-900 to-zinc-950',
    'from-violet-500/20 via-zinc-900 to-zinc-950',
    'from-cyan-500/20 via-zinc-900 to-zinc-950',
]

const GENRE_ICON_MAP: Record<string, LucideIcon> = {
    action: Flame,
    adventure: Compass,
    animation: Sparkles,
    comedy: Laugh,
    crime: Siren,
    documentary: Camera,
    drama: Drama,
    family: Users,
    fantasy: WandSparkles,
    history: Landmark,
    horror: Ghost,
    music: Music,
    mystery: Eye,
    romance: Heart,
    'science fiction': Rocket,
    'tv movie': Tv,
    thriller: Crosshair,
    war: Shield,
    western: Sun,
}

function getGenreIcon(genre: string): LucideIcon {
    return GENRE_ICON_MAP[genre.trim().toLowerCase()] ?? Film
}

function getGenreFocusKey(genre: string): string {
    return `GENRE_CARD_${genre.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}`
}

interface GenreCardProps {
    genre: string
    index: number
    onSelect: (genre: string) => void
}

const GenreCard = memo(function GenreCard({ genre, index, onSelect }: GenreCardProps) {
    const gradient = GENRE_GRADIENTS[index % GENRE_GRADIENTS.length]
    const GenreIcon = getGenreIcon(genre)

    return (
        <FocusableCarouselItem
            focusKey={getGenreFocusKey(genre)}
            onEnterPress={() => onSelect(genre)}
            className="basis-64 pl-8 sm:basis-72 md:basis-80 lg:basis-88"
        >
            <div
                className={cn(
                    'relative aspect-video w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-linear-to-br shadow-sm',
                    gradient,
                    'flex flex-col justify-end p-5',
                    'group-data-[focused=true]:border-4 group-data-[focused=true]:border-white',
                    'group-hover:border-4 group-hover:border-white'
                )}
            >
                <GenreIcon
                    className="pointer-events-none absolute top-1 right-1 size-28 text-white opacity-15"
                    strokeWidth={2.25}
                />
                <p className="relative z-10 truncate text-lg font-bold tracking-tight text-white md:text-xl">
                    {genre}
                </p>
            </div>
        </FocusableCarouselItem>
    )
})

interface GenresSectionProps {
    genres: string[]
    fromTrigger: string
}

export const GenresSection = memo(function GenresSection({
    genres,
    fromTrigger,
}: GenresSectionProps) {
    const navigate = useNavigate()
    const { ref: sectionFocusRef, focusKey: sectionFocusKey } = useFocusable({
        focusKey: 'GENRES_SECTION',
        saveLastFocusedChild: true,
        trackChildren: true,
    })

    if (!genres || genres.length === 0) return null

    const handleSelect = (genre: string) => {
        const container =
            document.querySelector('[data-slot="scroll-area-viewport"]') ||
            document.getElementById('home-scroll-container') ||
            document.querySelector('main')?.parentElement
        if (container) {
            setSavedHomeScroll(container.scrollTop, getGenreFocusKey(genre))
        }
        navigate({
            to: '.',
            search: (prev) => ({ ...prev, genre_name: genre, fromTrigger }),
        })
    }

    return (
        <FocusContext.Provider value={sectionFocusKey}>
            <section ref={sectionFocusRef} className="space-y-4">
                <div className="flex items-center gap-3 px-8 lg:px-16">
                    <Compass className="h-5 w-5 text-amber-400" />
                    <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
                        Genres
                    </h2>
                </div>
                <div className="relative">
                    <Carousel opts={{ align: 'start', dragFree: true }} className="w-full">
                        <CarouselContent className="-ml-4 py-4 px-8 lg:px-16 after:block after:w-8 after:shrink-0 lg:after:w-16">
                            {genres.map((genre, index) => (
                                <GenreCard
                                    key={genre}
                                    genre={genre}
                                    index={index}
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
