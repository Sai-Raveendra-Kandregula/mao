import { useEffect, useRef, type ReactNode } from 'react'
import { Film, RefreshCw } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '#components/ui/button'
import { MovieItem } from '#components/mao/movie-item'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'

export interface TitleGridProps {
    movies: MovieSummary[]
    from: string
    linkTo?: '.' | '/'
    saveScrollState?: boolean
    isLoading?: boolean
    isError?: boolean
    error?: unknown
    onRetry?: () => void
    hasNextPage?: boolean
    isFetchingNextPage?: boolean
    onLoadMore?: () => void
    emptyState?: ReactNode
    endLabel?: string
    onHoverMovie?: (movie: MovieSummary) => void
    onSelectMovie?: (movie: MovieSummary) => void
    className?: string
}

const GRID_CLASS =
    'grid grid-cols-2 gap-6 @lg:grid-cols-3 @2xl:grid-cols-4 @2xl:gap-8 @4xl:grid-cols-5 @5xl:grid-cols-6'

export function TitleGrid({
    movies,
    from,
    linkTo = '.',
    saveScrollState = false,
    isLoading = false,
    isError = false,
    error,
    onRetry,
    hasNextPage = false,
    isFetchingNextPage = false,
    onLoadMore,
    emptyState,
    endLabel = 'End of list',
    onHoverMovie,
    onSelectMovie,
    className,
}: TitleGridProps) {
    const sentinelRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const sentinel = sentinelRef.current
        if (!sentinel || !hasNextPage || isFetchingNextPage || !onLoadMore) return

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0]?.isIntersecting) {
                    onLoadMore()
                }
            },
            { rootMargin: '100% 0px' }
        )

        observer.observe(sentinel)
        return () => observer.disconnect()
    }, [hasNextPage, isFetchingNextPage, onLoadMore])

    if (isError) {
        return (
            <div className="my-8 rounded-2xl border border-rose-900/50 bg-rose-950/20 p-6 text-center text-sm text-rose-300">
                <p className="font-semibold">Failed to load titles</p>
                <p className="mt-1 text-xs text-rose-400">
                    {(error as any)?.data?.error || (error as Error)?.message || 'Unknown network error'}
                </p>
                {onRetry && (
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={onRetry}
                        className="mt-4 border-rose-800 bg-rose-900/30 text-rose-200 hover:bg-rose-900/50"
                    >
                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                        Try Again
                    </Button>
                )}
            </div>
        )
    }

    if (isLoading) {
        return (
            <div className={cn('@container', className)}>
                <div className={GRID_CLASS}>
                    {Array.from({ length: 12 }).map((_, i) => (
                        <div
                            key={i}
                            className="aspect-2/3 w-full animate-pulse rounded-xl border border-zinc-800/80 bg-zinc-900/50"
                        />
                    ))}
                </div>
            </div>
        )
    }

    if (movies.length === 0) {
        if (emptyState) {
            return <>{emptyState}</>
        }
        return (
            <div className="flex flex-col items-center justify-center py-20 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/60 text-zinc-500">
                    <Film className="h-8 w-8" />
                </div>
                <h2 className="mt-4 text-xl font-bold text-white">No titles found</h2>
            </div>
        )
    }

    return (
        <div className={cn('@container space-y-8', className)}>
            <div className={GRID_CLASS}>
                {movies.map((movie, idx) => (
                    <MovieItem
                        key={movie.id}
                        movie={movie}
                        index={idx}
                        from={from}
                        linkTo={linkTo}
                        saveScrollState={saveScrollState}
                        onHoverMovie={(m) => {
                            onHoverMovie?.(m)
                            if (hasNextPage && !isFetchingNextPage && onLoadMore && idx >= movies.length - 12) {
                                onLoadMore()
                            }
                        }}
                        onSelect={onSelectMovie}
                    />
                ))}
            </div>

            {hasNextPage && <div ref={sentinelRef} className="h-4 w-full" aria-hidden="true" />}

            {isFetchingNextPage && (
                <div className="flex items-center justify-center gap-2.5 py-4 text-zinc-400">
                    <RefreshCw className="h-4 w-4 animate-spin text-amber-400" />
                    <span className="text-xs font-medium tracking-wide">Loading more titles...</span>
                </div>
            )}

            {!hasNextPage && (
                <div className="border-t border-zinc-900 py-8 text-center text-xs text-zinc-500">
                    {endLabel} • {movies.length} {movies.length === 1 ? 'title' : 'titles'} total
                </div>
            )}
        </div>
    )
}
