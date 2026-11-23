import { Link } from "@tanstack/react-router"
import type { MovieSummary } from "../../api/generated/types/MovieSummary"
import { cn } from "cn"
import { Film, Star } from "lucide-react"

export function MovieItem({
    movie,
    onHoverMovie,
    showRating = false
}: {
    movie: MovieSummary
    onHoverMovie: (movie: MovieSummary) => void
    showRating ?: boolean
}) {
    const posterUrl = movie.images?.poster_url
    return (
        <Link
            to="/library/title/$id"
            params={{ id: String(movie.id) }}
            onFocus={() => onHoverMovie(movie)}
            className="group block select-none focus:outline-none"
        >
            {/* Poster Card Container */}
            <div
                className={cn(
                    'relative aspect-2/3 w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900 shadow-lg',
                    'transition-all duration-300 ease-out',
                    'group-hover:scale-105 group-hover:border-amber-400/80 group-hover:shadow-2xl group-hover:shadow-amber-500/10',
                    'group-focus-visible:ring-2 group-focus-visible:ring-amber-400',
                    //   isHovered && 'border-amber-400/60 ring-1 ring-amber-400/40',
                )}
            >
                {posterUrl ? (
                    <img
                        src={posterUrl}
                        alt={movie.title}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-103"
                        loading="lazy"
                    />
                ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center">
                        <Film className="h-10 w-10 text-zinc-600" />
                        <span className="mt-2 text-xs font-medium text-zinc-400">
                            {movie.title}
                        </span>
                    </div>
                )}

                {/* Rating Badge Overlay */}
                {showRating && typeof movie.vote_average === 'number' && movie.vote_average > 0 && (
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-md bg-black/80 border border-foreground/20 px-2 py-0.75 text-[12px] font-semibold text-amber-400 backdrop-blur-sm shadow-xl/75">
                        <Star className="h-3 w-3 fill-current text-current" />
                        {movie.vote_average.toFixed(1)}
                    </div>
                )}

                {/* Subtle bottom gradient inside poster */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-black/80 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
            </div>

            {/* Movie Metadata Label below Poster */}
            <div className="mt-3 px-1">
                <h3 className="truncate text-sm font-semibold text-zinc-100 transition-colors group-hover:text-amber-400">
                    {movie.title}
                </h3>
                <div className="mt-0.5 flex items-center justify-between text-xs text-zinc-400">
                    <span>
                        {movie.release_date
                            ? movie.release_date.split('-')[0]
                            : 'N/A'}
                    </span>
                </div>
            </div>
        </Link>
    )
}