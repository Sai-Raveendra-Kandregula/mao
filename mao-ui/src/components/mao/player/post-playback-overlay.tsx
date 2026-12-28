import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Film, Sparkles } from 'lucide-react'
import { motion } from 'motion/react'
import { cn } from 'cn'
import { FocusingButton } from '#components/focus-btn'
import { MovieReactionPicker } from '#components/mao/movie-reaction-picker'
import { FocusContext, useFocusable } from '#lib/spatial-navigation'
import { getCachedImageUrl } from '#lib/image-cache'
import { useGetSimilarMovies } from '../../../api/generated/hooks/useGetSimilarMovies'
import { useGetRecommendedMovies } from '../../../api/generated/hooks/useGetRecommendedMovies'
import type { MovieReactionKey } from '../../../api/generated/types/MovieReaction'
import type { MovieSummary } from '../../../api/generated/types/MovieSummary'

export function computeMiniPlayerLayout(vw: number, vh: number) {
    const targetW = vw >= 640 ? 384 : 288
    const targetH = (targetW * 9) / 16
    if (vw <= 0 || vh <= 0) {
        return { scale: 0.25, width: targetW, height: targetH }
    }
    const scale = Math.min(targetW / vw, targetH / vh)
    return {
        scale,
        width: vw * scale,
        height: vh * scale,
    }
}

export interface PostPlaybackOverlayProps {
    open: boolean
    movieId: number
    isEpisode?: boolean
    movieTitle: string
    backdropUrl?: string | null
    initialReaction?: MovieReactionKey | null
    hasMiniPlayer?: boolean
    miniPlayerSize?: { width: number; height: number }
    onExpandVideo?: () => void
    onExitToTitle: () => void
    onSelectSuggestion: (movie: MovieSummary) => void
    nextEpisode?: {
        id: number
        season_number: number
        episode_number: number
        name: string
    } | null
    onPlayNextEpisode?: (episodeId: number) => void
}

function SuggestionCard({
    movie,
    onSelect,
    onInteract,
}: {
    movie: MovieSummary
    onSelect: (movie: MovieSummary) => void
    onInteract: () => void
}) {
    const { ref, focused } = useFocusable<HTMLButtonElement>({
        focusKey: `POST_PLAY_SUGGESTION_${movie.id}`,
        onFocus: () => {
            onInteract()
            ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
        },
        onEnterPress: () => onSelect(movie),
    })

    const posterSrc = getCachedImageUrl(movie.images?.poster_thumb_url || movie.images?.poster_url)
    const year = movie.release_date ? movie.release_date.slice(0, 4) : null

    return (
        <button
            ref={ref}
            type="button"
            onClick={() => onSelect(movie)}
            onMouseEnter={onInteract}
            className={cn(
                'group relative flex w-36 shrink-0 flex-col gap-2 text-left outline-none transition-transform duration-150 sm:w-44',
                focused ? 'scale-105' : 'hover:scale-[1.03]'
            )}
        >
            <div
                className={cn(
                    'relative aspect-[2/3] w-full overflow-hidden rounded-xl border bg-zinc-900 shadow-lg transition-all',
                    focused
                        ? 'border-white ring-2 ring-white/80'
                        : 'border-white/15 group-hover:border-white/40'
                )}
            >
                {posterSrc ? (
                    <img
                        src={posterSrc}
                        alt={movie.title}
                        className="h-full w-full object-cover"
                        loading="lazy"
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center text-white/30">
                        <Film className="size-8" />
                    </div>
                )}
            </div>
            <div className="min-w-0 px-0.5">
                <p className="truncate text-sm font-medium text-white">{movie.title}</p>
                {year && <p className="text-xs text-white/55">{year}</p>}
            </div>
        </button>
    )
}

function MiniPlayerFocusTarget({
    onExpand,
    onInteract,
    size,
}: {
    onExpand: () => void
    onInteract: () => void
    size?: { width: number; height: number }
}) {
    const { ref, focused } = useFocusable<HTMLButtonElement>({
        focusKey: 'POST_PLAY_MINI_PLAYER',
        onFocus: onInteract,
        onEnterPress: onExpand,
    })

    return (
        <button
            ref={ref}
            type="button"
            onClick={onExpand}
            onMouseEnter={onInteract}
            aria-label="Return to fullscreen playback"
            style={size ? { width: size.width, height: size.height } : undefined}
            className={cn(
                'fixed top-6 right-8 z-[65] cursor-pointer rounded-xl transition-all outline-none',
                !size && 'aspect-video w-72 sm:w-96',
                focused
                    ? 'ring-4 ring-white shadow-2xl'
                    : 'ring-1 ring-white/20 hover:ring-2 hover:ring-white/70'
            )}
        >
            <span
                className={cn(
                    'pointer-events-none absolute top-full right-0 mt-2 whitespace-nowrap rounded-md bg-black/80 px-2.5 py-1 text-xs font-medium text-white transition-opacity',
                    focused ? 'opacity-100' : 'opacity-0'
                )}
            >
                Return to Player
            </span>
        </button>
    )
}

export function PostPlaybackOverlay({
    open,
    movieId,
    isEpisode = false,
    movieTitle,
    backdropUrl,
    initialReaction = null,
    hasMiniPlayer = false,
    miniPlayerSize,
    onExpandVideo,
    onExitToTitle,
    onSelectSuggestion,
    nextEpisode,
    onPlayNextEpisode,
}: PostPlaybackOverlayProps) {
    const [reaction, setReaction] = useState<MovieReactionKey | null>(initialReaction ?? null)
    const [countdown, setCountdown] = useState(10)
    const [timerStopped, setTimerStopped] = useState(false)

    useEffect(() => {
        setReaction(initialReaction ?? null)
    }, [initialReaction, movieId])

    useEffect(() => {
        if (!open) return
        setCountdown(10)
        setTimerStopped(false)
    }, [open, movieId])

    const stopTimer = useCallback(() => {
        setTimerStopped(true)
    }, [])

    useEffect(() => {
        if (!open || timerStopped) return
        if (countdown <= 0) {
            onExitToTitle()
            return
        }
        const id = window.setTimeout(() => {
            setCountdown((c) => c - 1)
        }, 1000)
        return () => window.clearTimeout(id)
    }, [open, timerStopped, countdown, onExitToTitle])

    // Stop auto-timeout on any keyboard/remote navigation while overlay is open
    useEffect(() => {
        if (!open || timerStopped) return
        const onKeyDown = () => stopTimer()
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
    }, [open, timerStopped, stopTimer])

    const { ref: containerRef, focusKey } = useFocusable({
        focusKey: 'POST_PLAYBACK_OVERLAY',
        focusable: open,
        isFocusBoundary: true,
        trackChildren: true,
    })

    const isDisliked = reaction === 'dislike'

    const { data: similarData, isLoading: isSimilarLoading } = useGetSimilarMovies(
        { path: { id: movieId }, query: { limit: 10 } },
        { query: { enabled: open && movieId > 0 } }
    )

    const { data: recommendedData, isLoading: isRecommendedLoading } = useGetRecommendedMovies(
        { query: { limit: 10 } },
        { query: { enabled: open && isDisliked } }
    )

    const suggestions = useMemo(() => {
        if (isDisliked) {
            return (recommendedData?.recommended ?? []).filter((m) => m.id !== movieId)
        }
        return similarData?.movies ?? []
    }, [isDisliked, movieId, recommendedData?.recommended, similarData?.movies])

    const isSuggestionsLoading = isDisliked ? isRecommendedLoading : isSimilarLoading
    const cachedBackdrop = getCachedImageUrl(backdropUrl)

    if (!open) return null

    return (
        <FocusContext.Provider value={focusKey}>
            <motion.div
                ref={containerRef}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
                onPointerMove={stopTimer}
                className="fixed inset-0 z-50 flex h-screen w-screen flex-col justify-between overflow-hidden bg-black/95 text-white"
            >
                {cachedBackdrop && (
                    <div className="pointer-events-none fixed inset-0 overflow-hidden">
                        <img
                            src={cachedBackdrop}
                            alt=""
                            className="h-full w-full scale-105 object-cover opacity-25 blur-xl"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/75 to-black/55" />
                    </div>
                )}

                {hasMiniPlayer && onExpandVideo && (
                    <MiniPlayerFocusTarget onExpand={onExpandVideo} onInteract={stopTimer} size={miniPlayerSize} />
                )}

                <div className="relative z-10 flex h-full w-full flex-col justify-between px-8 py-10 sm:px-12 lg:px-16 lg:py-12">
                    <div className={cn('flex flex-col gap-5', hasMiniPlayer && 'pr-76 sm:pr-[26rem]')}>
                        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
                            How was {movieTitle || 'this title'}?
                        </h1>

                        <div className="flex flex-wrap items-center gap-4">
                            {!isEpisode && (
                                <MovieReactionPicker
                                    movieId={movieId}
                                    value={reaction}
                                    onChange={(next) => {
                                        stopTimer()
                                        setReaction(next)
                                    }}
                                    focusKeyPrefix="POST_PLAY_REACTION"
                                    onInteract={stopTimer}
                                />
                            )}

                            {nextEpisode && onPlayNextEpisode && (
                                <FocusingButton
                                    focusKey="POST_PLAY_NEXT_EPISODE"
                                    focusOnMount
                                    variant="default"
                                    size="lg"
                                    onClick={() => {
                                        stopTimer()
                                        onPlayNextEpisode(nextEpisode.id)
                                    }}
                                    className="h-12 gap-2 bg-white px-6 text-base font-semibold text-black shadow-lg hover:bg-white/90"
                                >
                                    <span>
                                        Next Episode: S{String(nextEpisode.season_number).padStart(2, '0')}E
                                        {String(nextEpisode.episode_number).padStart(2, '0')} — {nextEpisode.name}
                                    </span>
                                </FocusingButton>
                            )}

                            <FocusingButton
                                focusKey="POST_PLAY_BACK_TO_TITLE"
                                focusOnMount={!nextEpisode}
                                variant="default"
                                size="lg"
                                onClick={onExitToTitle}
                                className="h-12 gap-2 bg-white px-6 text-base font-semibold text-black shadow-lg hover:bg-white/90"
                            >
                                <ArrowLeft className="size-4" />
                                <span>
                                    {timerStopped
                                        ? 'Go to Movie'
                                        : `Go to Movie (${countdown}s)`}
                                </span>
                            </FocusingButton>
                        </div>
                    </div>

                    <div className="flex flex-col gap-3">
                        <div className="flex items-center gap-2 text-lg font-semibold text-white/90">
                            <Sparkles className="size-5 text-amber-300" />
                            <span>
                                {isDisliked ? 'Recommended for You' : 'More Like This'}
                            </span>
                        </div>

                        {isSuggestionsLoading ? (
                            <div className="flex gap-5 overflow-hidden py-3">
                                {Array.from({ length: 6 }).map((_, idx) => (
                                    <div
                                        key={idx}
                                        className="aspect-[2/3] w-36 shrink-0 animate-pulse rounded-xl bg-white/10 sm:w-44"
                                    />
                                ))}
                            </div>
                        ) : suggestions.length > 0 ? (
                            <div className="flex gap-5 overflow-x-auto px-2 py-3 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                                {suggestions.map((m) => (
                                    <SuggestionCard
                                        key={m.id}
                                        movie={m}
                                        onSelect={onSelectSuggestion}
                                        onInteract={stopTimer}
                                    />
                                ))}
                            </div>
                        ) : (
                            <p className="text-sm text-white/55">
                                No similar titles available right now.
                            </p>
                        )}
                    </div>
                </div>
            </motion.div>
        </FocusContext.Provider>
    )
}
