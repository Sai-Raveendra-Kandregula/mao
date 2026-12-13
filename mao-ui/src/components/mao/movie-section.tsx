import { useFocusable } from "@noriginmedia/norigin-spatial-navigation"
import type { GetMoviesSortKey } from "../../api/generated/types/GetMovies"
import type { MovieSummary } from "../../api/generated/types/MovieSummary"
import { isWebOS } from "#lib/platform"
import { Link, useNavigate } from "@tanstack/react-router"
import { ChevronRight } from "lucide-react"
import { cn } from "cn"
import { MovieItem } from "./movie-item"
import { memo, useEffect } from "react"
import { saveCurrentHomeScroll } from "#lib/scroll-memory"
import { MaoCarousel, useMaoCarouselItem } from "./perf-components/CSSCarousel"

interface HomeMovieSectionProps {
    title: string
    icon?: React.ReactNode
    movies: MovieSummary[]
    isLoading?: boolean
    showRating?: boolean
    viewMoreSearch?: {
        sort?: GetMoviesSortKey
        genre?: string[]
    }
    children?: React.ReactNode
}

function ViewMoreCard({
    viewMoreSearch,
    sectionTitle,
    index: _index,
}: {
    viewMoreSearch: { sort?: GetMoviesSortKey; genre?: string[] }
    sectionTitle: string
    index?: number
}) {
    const navigate = useNavigate()
    const focusKey = `VIEW_MORE_${sectionTitle.replace(/\s+/g, '_').toUpperCase()}`
    const openViewAll = () => {
        saveCurrentHomeScroll(focusKey)
        navigate({
            to: '.',
            search: (prev) => ({
                ...prev,
                view_all_sort: viewMoreSearch.sort,
                fromTrigger: `view_all_${viewMoreSearch.sort || 'all'}`,
            }),
        })
    }

    const carousel = useMaoCarouselItem()
    const { ref, focused } = useFocusable({
        focusKey,
        onEnterPress: openViewAll,
    })

    useEffect(() => {
        if (focused && ref.current) {
            ref.current.focus({ preventScroll: true })
            if (carousel) {
                carousel.scrollToElement(ref.current)
            } else {
                ref.current.scrollIntoView({
                    behavior: 'smooth',
                    block: 'center',
                })
            }
        }
    }, [focused, ref, carousel])

    return (
        <Link
            ref={ref}
            to="."
            search={(prev) => ({
                ...prev,
                view_all_sort: viewMoreSearch.sort,
                fromTrigger: `view_all_${viewMoreSearch.sort || 'all'}`,
            })}
            onClick={(e) => {
                e.preventDefault()
                openViewAll()
            }}
            className="group block h-full select-none outline-none! focus:outline-none"
        >
            <div
                className={cn(
                    'relative aspect-2/3 w-full overflow-hidden rounded-2xl border-2 border-dashed border-zinc-800 bg-zinc-900/40 p-4',
                    'flex flex-col items-center justify-center text-center gap-3 transition-colors duration-150',
                    focused && 'border-4 border-solid border-white',
                    'group-focus:border-4 group-focus:border-solid group-focus:border-white',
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
        </Link>
    )
}

export const MovieSection = memo(function MovieSection({
    title,
    icon,
    movies,
    isLoading,
    viewMoreSearch,
    showRating = false,
    children,
}: HomeMovieSectionProps) {
    const sectionFocusKey = `SECTION_${title.replace(/\s+/g, '_').toUpperCase()}`

    if (!isLoading && movies.length === 0 && !children) {
        return null
    }

    return (
        <section className="pt-2 min-w-0 overflow-x-visible *:px-8 lg:*:px-16">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-4 px-8 lg:px-16">
                {!isWebOS() && viewMoreSearch ? (
                    <Link
                        to="."
                        search={(prev) => ({
                            ...prev,
                            view_all_sort: viewMoreSearch.sort,
                            fromTrigger: `view_all_${viewMoreSearch.sort || 'all'}`,
                        })}
                        onClick={() => {
                            saveCurrentHomeScroll(`VIEW_MORE_${title.replace(/\s+/g, '_').toUpperCase()}`)
                        }}
                        className="group inline-flex items-center gap-2.5 text-white transition-colors hover:text-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-lg pr-2 py-0.5 cursor-pointer"
                    >
                        {icon}
                        <h2 className="text-xl font-bold tracking-tight md:text-2xl">
                            {title}
                        </h2>
                        <ChevronRight className="h-5 w-5 text-zinc-400 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-amber-400" />
                    </Link>
                ) : (
                    <div className="flex items-center gap-3">
                        {icon}
                        <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
                            {title}
                        </h2>
                    </div>
                )}
            </div>

            {children}

            {/* Loading Skeleton */}
            {isLoading && (
                <div className="flex gap-4 overflow-hidden py-3">
                    {[...Array(6)].map((_, i) => (
                        <div
                            key={i}
                            className="aspect-2/3 w-40 shrink-0 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/60"
                        />
                    ))}
                </div>
            )}

            {/* Movie Carousel */}
            {!isLoading && movies.length > 0 && (
                <div className="relative w-full px-0!">
                    <MaoCarousel 
                        id={sectionFocusKey}
                        windowClassName='w-full mx-0 px-8 lg:px-16'
                    >
                        {movies.map((movie, index) => (
                            <MovieItem key={movie.id} prefetch movie={movie} index={index} showRating={showRating} from={title} />
                        ))}
                        {viewMoreSearch && (
                            <ViewMoreCard
                                viewMoreSearch={viewMoreSearch}
                                sectionTitle={title}
                                index={movies.length}
                            />
                        )}
                    </MaoCarousel>
                </div>
            )}
        </section>
    )
})
