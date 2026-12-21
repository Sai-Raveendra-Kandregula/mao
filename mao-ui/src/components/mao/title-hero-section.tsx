import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Film, Heart, InfoIcon, PlayIcon, PlusIcon, RotateCcw, ThumbsDown, ThumbsUp } from 'lucide-react'
import { AnimatePresence, motion, useIsPresent, useMotionValue, useTransform, type MotionValue } from 'motion/react'
import { FocusingButton } from '#components/focus-btn'
import { MovieReactionPicker } from '#components/mao/movie-reaction-picker'
import { FocusContext, SpatialNavigation, setFocus, useFocusable } from '#lib/spatial-navigation'
import { useIsWebOS } from '#lib/platform'
import { getCachedImageUrl } from '#lib/image-cache'
import { cn } from 'cn'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getMovieWatchProgressQueryOptions } from '../../api/generated/hooks/useGetMovieWatchProgress'
import { getMovieByIdQueryKey } from '../../api/generated/hooks/useGetMovieById'
import { getHomeQueryKey } from '../../api/generated/hooks/useGetHome'
import { getWatchlistQueryKey } from '../../api/generated/hooks/useGetWatchlist'
import { useAddMovieToWatchlist } from '../../api/generated/hooks/useAddMovieToWatchlist'
import { useRemoveMovieFromWatchlist } from '../../api/generated/hooks/useRemoveMovieFromWatchlist'
import type { GetMovieByIdStatus200 } from '../../api/generated/types/GetMovieById'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'

const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 1080
const hideHeight = viewportHeight / 1.5

const backdropSweepVariants = {
    enter: (dir: number) => ({
        x: dir >= 0 ? '8%' : '-8%',
        opacity: 0,
        scale: 1.04,
    }),
    center: {
        x: '0%',
        opacity: 1,
        scale: 1,
    },
    exit: (dir: number) => ({
        x: dir >= 0 ? '-8%' : '8%',
        opacity: 0,
    }),
}

function CollectionBackdropImage({
    src,
    alt,
}: {
    src?: string
    alt: string
}) {
    const [displayedSrc, setDisplayedSrc] = useState(src)
    const [loadedSrc, setLoadedSrc] = useState<string | undefined>(undefined)
    const imgRef = useRef<HTMLImageElement>(null)

    useEffect(() => {
        if (src === displayedSrc) return
        const timer = setTimeout(() => {
            setDisplayedSrc(src)
        }, 260)
        return () => clearTimeout(timer)
    }, [src, displayedSrc])

    useEffect(() => {
        const img = imgRef.current
        if (!displayedSrc || !img) return
        if (img.complete && img.naturalWidth > 0) {
            const raf = requestAnimationFrame(() => setLoadedSrc(displayedSrc))
            return () => cancelAnimationFrame(raf)
        }
    }, [displayedSrc])

    if (!displayedSrc) return null

    const visible = src === displayedSrc && loadedSrc === displayedSrc

    return (
        <img
            ref={imgRef}
            src={displayedSrc}
            alt={alt}
            onLoad={() => setLoadedSrc(displayedSrc)}
            style={{ objectPosition: 'top center' }}
            className={cn(
                'absolute inset-0 h-full w-full object-cover transition-opacity duration-350 ease-out',
                visible ? 'opacity-100' : 'opacity-0'
            )}
            loading="eager"
        />
    )
}

interface HeroBackdropImageProps {
    src: string
    alt: string
    layoutId?: string
    backdropSlideDirection?: number
    skipInitialFade: boolean
}

function HeroBackdropImage({
    src,
    alt,
    layoutId,
    backdropSlideDirection,
    skipInitialFade,
}: HeroBackdropImageProps) {
    const isPresent = useIsPresent()

    return (
        <motion.img
            layoutId={isPresent ? layoutId : undefined}
            src={src}
            alt={alt}
            custom={backdropSlideDirection}
            variants={backdropSlideDirection !== undefined ? backdropSweepVariants : undefined}
            initial={
                backdropSlideDirection !== undefined
                    ? 'enter'
                    : skipInitialFade
                        ? false
                        : { opacity: 0, scale: 1.06 }
            }
            animate={backdropSlideDirection !== undefined ? 'center' : { opacity: 1, scale: 1 }}
            exit={backdropSlideDirection !== undefined ? 'exit' : { opacity: 0 }}
            transition={
                backdropSlideDirection !== undefined
                    ? { duration: 0.55, ease: [0.22, 1, 0.36, 1] }
                    : { duration: 0.4, ease: [0.22, 1, 0.36, 1] }
            }
            style={{ objectPosition: 'top center' }}
            className="absolute inset-0 h-full w-full object-cover transform-gpu"
            loading="eager"
        />
    )
}

export type TitleHeroMovie = GetMovieByIdStatus200 | MovieSummary

export interface TitleHeroSectionProps {
    movie: TitleHeroMovie
    fromTrigger?: string
    isFromOverlay?: boolean
    isReady?: boolean
    animateFromBelow?: boolean
    fallbackBackdropUrl?: string
    backdropSlideDirection?: number
    scrollY?: MotionValue<number>
    showActions?: boolean
    focusPlayOnMount?: boolean
    onPlay?: () => void
    onRestart?: () => void
    onPlus?: () => void
    onInfo?: () => void
    className?: string
    children?: ReactNode
}

export function TitleHeroSection({
    movie,
    fromTrigger,
    isFromOverlay = false,
    isReady = true,
    animateFromBelow = false,
    fallbackBackdropUrl,
    backdropSlideDirection,
    scrollY: externalScrollY,
    showActions = true,
    focusPlayOnMount = true,
    onPlay,
    onRestart,
    onPlus,
    onInfo,
    className,
    children,
}: TitleHeroSectionProps) {
    const isTV = useIsWebOS()
    const fallbackScrollY = useMotionValue(0)
    const scrollY = externalScrollY ?? fallbackScrollY

    const { ref: actionsRef, focusKey: actionsFocusKey } = useFocusable({
        focusKey: 'TITLE_ACTIONS',
        focusable: showActions && isReady,
        saveLastFocusedChild: true,
        trackChildren: true,
    })

    const [reactionOpen, setReactionOpen] = useState(false)
    const reactionContainerRef = useRef<HTMLDivElement>(null)
    const { ref: reactionPopoverRef, focusKey: reactionPopoverFocusKey } = useFocusable({
        focusKey: 'TITLE_REACTION_POPOVER_CONTAINER',
        focusable: reactionOpen,
        isFocusBoundary: true,
        trackChildren: true,
    })

    useEffect(() => {
        setReactionOpen(false)
    }, [movie.id])

    useEffect(() => {
        if (!reactionOpen) return
        const handlePointerDown = (e: PointerEvent) => {
            if (reactionContainerRef.current && !reactionContainerRef.current.contains(e.target as Node)) {
                setReactionOpen(false)
            }
        }
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' || e.key === 'Backspace') {
                e.preventDefault()
                e.stopPropagation()
                setReactionOpen(false)
                setFocus('TITLE_ACTION_REACTION')
            }
        }
        window.addEventListener('pointerdown', handlePointerDown)
        window.addEventListener('keydown', handleKeyDown, true)
        return () => {
            window.removeEventListener('pointerdown', handlePointerDown)
            window.removeEventListener('keydown', handleKeyDown, true)
        }
    }, [reactionOpen])

    const hasFullDetails = 'crew' in movie
    const queryClient = useQueryClient()
    const [inWatchlist, setInWatchlist] = useState(Boolean(hasFullDetails && movie.in_watchlist))
    useEffect(() => {
        setInWatchlist(Boolean('crew' in movie && movie.in_watchlist))
    }, [movie])

    const addWatchlistMutation = useAddMovieToWatchlist()
    const removeWatchlistMutation = useRemoveMovieFromWatchlist()
    const isWatchlistPending = addWatchlistMutation.isPending || removeWatchlistMutation.isPending

    const handleToggleWatchlist = () => {
        if (onPlus) {
            onPlus()
            return
        }
        if (!hasFullDetails || isWatchlistPending) return
        const prev = inWatchlist
        const next = !prev
        setInWatchlist(next)
        const invalidate = () => {
            queryClient.invalidateQueries({ queryKey: getMovieByIdQueryKey({ path: { id: movie.id } }) })
            queryClient.invalidateQueries({ queryKey: getHomeQueryKey() })
            queryClient.invalidateQueries({ queryKey: getWatchlistQueryKey() })
        }
        if (next) {
            addWatchlistMutation.mutate(
                { path: { id: movie.id } },
                {
                    onSuccess: invalidate,
                    onError: () => setInWatchlist(prev),
                }
            )
        } else {
            removeWatchlistMutation.mutate(
                { path: { id: movie.id } },
                {
                    onSuccess: invalidate,
                    onError: () => setInWatchlist(prev),
                }
            )
        }
    }
    const { data: fetchedProgress, isPending: isProgressQueryLoading } = useQuery({
        ...getMovieWatchProgressQueryOptions({ path: { movieId: movie.id } }),
        enabled: showActions && movie.id > 0 && !hasFullDetails && backdropSlideDirection === undefined,
        retry: (failureCount, error) => (error as { status?: number })?.status !== 404 && failureCount < 1,
        staleTime: 0,
        gcTime: 0,
        refetchOnMount: 'always',
    })
    const progress = hasFullDetails || backdropSlideDirection !== undefined ? (movie.watch_progress ?? undefined) : fetchedProgress
    const isProgressLoading = !hasFullDetails && backdropSlideDirection === undefined && isProgressQueryLoading

    useEffect(() => {
        if (backdropSlideDirection !== undefined) return
        void SpatialNavigation.updateAllLayouts()
    }, [isProgressLoading, backdropSlideDirection])

    const hasSavedProgress = Boolean(progress && !progress.completed && progress.position_seconds > 0)

    const y = useTransform(scrollY, [0, 500], [0, 200])
    const scale = useTransform(scrollY, [0, 500], [1, 1.18])
    const opacity = useTransform(scrollY, [0, hideHeight], [1, 0])
    const overlayOpacity = useTransform(scrollY, [hideHeight, hideHeight * 1.01], [1, 0])
    const filter = useTransform(
        scrollY,
        [0, hideHeight],
        !isTV
            ? ['brightness(40%) blur(0px)', 'brightness(40%) blur(10px)']
            : ['brightness(40%)', 'brightness(0%)']
    )

    const rawPosterUrl = movie.images?.backdrop_url || movie.images?.poster_url || fallbackBackdropUrl
    const posterUrl = getCachedImageUrl(rawPosterUrl)
    const logoUrl = getCachedImageUrl(movie.images?.logo_url)
    const crew = 'crew' in movie ? movie.crew : undefined
    const cast = 'cast' in movie ? movie.cast : undefined
    const genres = 'genres' in movie ? movie.genres : undefined
    const tags = 'tags' in movie ? movie.tags : undefined
    const certification = 'certification' in movie ? movie.certification : undefined
    const runtime = 'runtime' in movie ? movie.runtime : undefined
    const tagline = 'tagline' in movie ? movie.tagline : undefined
    const directors = (crew || []).filter((c) => c.job.toLowerCase() === 'director')

    return (
        <motion.div
            id="title-hero-section"
            initial={isFromOverlay ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ type: 'tween', duration: 0.3, ease: 'easeOut' }}
            // overflow-hidden clips the scaled/translated image cleanly inside the hero bounds
            className={cn('h-screen min-h-0 w-full top-0 left-0 relative overflow-hidden', className)}
        >
            {isReady && (
                <motion.div
                    style={isTV ? undefined : { y, scale, opacity, filter }}
                    className={cn(
                        'pointer-events-none absolute inset-0 h-screen w-full overflow-hidden',
                        !isTV && 'will-change-transform'
                    )}
                >
                    {backdropSlideDirection !== undefined ? (
                        posterUrl ? (
                            <CollectionBackdropImage src={posterUrl} alt={movie.title} />
                        ) : (
                            <div className="absolute inset-0 flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center">
                                <Film className="h-10 w-10 text-zinc-600" />
                                <span className="mt-2 text-xs font-medium text-zinc-400">
                                    {movie.title}
                                </span>
                            </div>
                        )
                    ) : (
                        <AnimatePresence initial={false} custom={backdropSlideDirection} mode="popLayout">
                            {posterUrl ? (
                                <HeroBackdropImage
                                    key={rawPosterUrl}
                                    src={posterUrl}
                                    alt={movie.title}
                                    layoutId={isFromOverlay ? `title-${fromTrigger}-${movie.id}-backdrop` : undefined}
                                    backdropSlideDirection={backdropSlideDirection}
                                    skipInitialFade={Boolean(isFromOverlay && showActions)}
                                />
                            ) : (
                                <motion.div
                                    key="fallback-backdrop"
                                    initial={isFromOverlay && showActions ? false : { opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    transition={{ duration: 0.35, ease: 'easeOut' }}
                                    className="absolute inset-0 flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center"
                                >
                                    <Film className="h-10 w-10 text-zinc-600" />
                                    <span className="mt-2 text-xs font-medium text-zinc-400">
                                        {movie.title}
                                    </span>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    )}
                    {isTV && <div className="pointer-events-none absolute inset-0 bg-black/60" />}
                </motion.div>
            )}
            <motion.div
                style={isTV ? undefined : { opacity: overlayOpacity }}
                className="absolute top-0 h-screen w-full bg-linear-to-t from-popover to-50% to-transparent translate-z-0"
            />
            <div className="absolute top-0 h-full w-full">
                <div
                    id="title-hero"
                    data-hero="true"
                    className={cn(
                        'h-full max-w-500 mx-auto grid-cols-1 flex flex-col items-center justify-end gap-4 p-16 snap-start snap-always',
                        Boolean(children) && 'pb-4'
                    )}
                >
                    <AnimatePresence>
                        {isReady && (
                            <motion.div
                                initial={isFromOverlay ? false : animateFromBelow ? { opacity: 0, y: 24 } : { opacity: 0 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={animateFromBelow ? { opacity: 0, y: 12 } : { opacity: 0 }}
                                transition={{ type: 'tween', duration: 0.25, ease: 'easeOut' }}
                                className="flex w-full flex-col items-center gap-4"
                            >
                            <motion.div
                                key={`info-${movie.id}`}
                                layout={isFromOverlay && backdropSlideDirection === undefined ? 'y' : undefined}
                                layoutId={isFromOverlay && backdropSlideDirection === undefined ? `title-${fromTrigger}-${movie.id}-info` : undefined}
                                initial={isFromOverlay && (!showActions || backdropSlideDirection !== undefined) ? { opacity: 0, y: 14 } : undefined}
                                animate={isFromOverlay && (!showActions || backdropSlideDirection !== undefined) ? { opacity: 1, y: 0 } : undefined}
                                transition={{ duration: 0.25, ease: 'easeOut' }}
                                className="flex w-full flex-col items-center gap-4"
                            >
                                <div className="flex h-36 w-full items-center justify-center">
                                    {logoUrl ? (
                                        <img
                                            alt={movie.title}
                                            className="max-h-36 max-w-md object-contain"
                                            src={logoUrl}
                                        />
                                    ) : (
                                        <h1 className="line-clamp-2 max-w-2xl text-center text-5xl font-semibold">
                                            {movie.title}
                                        </h1>
                                    )}
                                </div>
                                <div className="space-y-3">
                                    <div className="flex min-h-6 items-center justify-center gap-2 text-foreground">
                                        {certification && (
                                            <>
                                                <span className="text-sm px-2 py-px bg-muted border border-foreground text-foreground rounded-sm font-semibold">
                                                    {certification}
                                                </span>
                                                {' • '}
                                            </>
                                        )}
                                        {movie.release_date && (
                                            <span>{movie.release_date.split('-')[0]}{runtime || (genres && genres.length > 0) ? ' • ' : ''}</span>
                                        )}
                                        {runtime ? `${runtime} mins${genres && genres.length > 0 ? ' • ' : ''}` : ''}
                                        {genres && genres.length > 0 && (
                                            <span>
                                                {genres
                                                    .slice(0, Math.min(2, genres.length))
                                                    .map((g) => g.name)
                                                    .join(' • ')}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex min-h-6 items-center justify-center gap-2">
                                        {tags && tags.map((t) => (
                                            <span
                                                key={t}
                                                className="bg-foreground text-muted rounded-sm px-2 font-semibold"
                                            >
                                                {t}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            </motion.div>

                            {showActions && (
                                <FocusContext.Provider
                                    value={actionsFocusKey}
                                >
                                    <motion.div
                                        ref={actionsRef}
                                        layout={isFromOverlay && backdropSlideDirection === undefined ? 'y' : undefined}
                                        layoutId={isFromOverlay && backdropSlideDirection === undefined ? `title-${fromTrigger}-${movie.id}-actions` : undefined}
                                        initial={false}
                                        animate={{ opacity: 1 }}
                                        transition={{
                                            duration: 0.2,
                                            ease: 'easeOut',
                                        }}
                                        className={cn(
                                            'w-full flex items-center justify-center gap-4 pt-4',
                                            '*:cursor-pointer [&>button]:hover:scale-105',
                                            '*:scroll-my-4'
                                        )}
                                    >
                                    {isProgressLoading ? (
                                        <>
                                            <div className="h-14 w-36 animate-pulse rounded-md bg-white/15" />
                                            <div className="size-14 animate-pulse rounded-md bg-white/15" />
                                            <div className="size-14 animate-pulse rounded-md bg-white/15" />
                                        </>
                                    ) : (
                                        <>
                                            <FocusingButton
                                                focusKey="TITLE_ACTION_PLAY"
                                                focusOnMount={focusPlayOnMount}
                                                onArrowPress={undefined}
                                                onClick={onPlay}
                                                size="lg"
                                                blockScrollPosition="end"
                                            >
                                                <PlayIcon className="fill-current" />{' '}
                                                {hasSavedProgress ? 'Continue Watching' :
                                                    (progress?.completed ? 'Watch Again' : 'Play')}
                                            </FocusingButton>
                                            {
                                                hasSavedProgress &&
                                                <FocusingButton
                                                    size="lg"
                                                    variant="outline"
                                                    focusKey="TITLE_ACTION_RESTART"
                                                    onArrowPress={undefined}
                                                    onClick={onRestart}
                                                    blockScrollPosition="end"
                                                >
                                                    <RotateCcw className="h-5 w-5" /> Watch from Beginning
                                                </FocusingButton>
                                            }
                                            <FocusingButton
                                                focusKey="TITLE_ACTION_PLUS"
                                                onArrowPress={undefined}
                                                onClick={handleToggleWatchlist}
                                                size="icon-lg"
                                                variant="outline"
                                                aria-pressed={inWatchlist}
                                                aria-label={inWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'}
                                                blockScrollPosition="end"
                                            >
                                                {inWatchlist ? <Check className="text-emerald-400" /> : <PlusIcon />}
                                            </FocusingButton>
                                            <FocusingButton
                                                focusKey="TITLE_ACTION_INFO"
                                                onArrowPress={undefined}
                                                size="icon-lg"
                                                variant="outline"
                                                onClick={onInfo}
                                                blockScrollPosition="end"
                                            >
                                                <InfoIcon />
                                            </FocusingButton>
                                            {hasFullDetails && (
                                                <div ref={reactionContainerRef} className="relative">
                                                    <FocusingButton
                                                        focusKey="TITLE_ACTION_REACTION"
                                                        onArrowPress={undefined}
                                                        size="icon-lg"
                                                        variant="outline"
                                                        aria-expanded={reactionOpen}
                                                        aria-label="Rate title"
                                                        onClick={() => setReactionOpen((prev) => !prev)}
                                                        blockScrollPosition="end"
                                                    >
                                                        {movie.user_reaction === 'dislike' ? (
                                                            <ThumbsDown className="fill-current text-rose-400" />
                                                        ) : movie.user_reaction === 'love' ? (
                                                            <Heart className="fill-current text-pink-400" />
                                                        ) : movie.user_reaction === 'like' ? (
                                                            <ThumbsUp className="fill-current text-emerald-400" />
                                                        ) : (
                                                            <ThumbsUp />
                                                        )}
                                                    </FocusingButton>
                                                    <AnimatePresence>
                                                        {reactionOpen && (
                                                            <FocusContext.Provider value={reactionPopoverFocusKey}>
                                                                <motion.div
                                                                    ref={reactionPopoverRef}
                                                                    initial={{ opacity: 0, y: 8, scale: 0.96 }}
                                                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                                                    exit={{ opacity: 0, y: 8, scale: 0.96 }}
                                                                    transition={{ duration: 0.16, ease: 'easeOut' }}
                                                                    className="absolute bottom-full left-1/2 z-50 mb-3 -translate-x-1/2 rounded-xl border border-white/15 bg-zinc-950/95 p-2 shadow-2xl backdrop-blur-md"
                                                                >
                                                                    <MovieReactionPicker
                                                                        movieId={movie.id}
                                                                        value={movie.user_reaction ?? null}
                                                                        compact
                                                                        focusInitialOnMount
                                                                        focusKeyPrefix="TITLE_REACTION_POPOVER"
                                                                        onChange={() => {
                                                                            setReactionOpen(false)
                                                                            setFocus('TITLE_ACTION_REACTION')
                                                                        }}
                                                                    />
                                                                </motion.div>
                                                            </FocusContext.Provider>
                                                        )}
                                                    </AnimatePresence>
                                                </div>
                                            )}
                                        </>
                                    )}
                                    </motion.div>
                                </FocusContext.Provider>
                            )}

                            <motion.div
                                key={`details-${movie.id}`}
                                layout={isFromOverlay && backdropSlideDirection === undefined ? 'y' : undefined}
                                layoutId={isFromOverlay && backdropSlideDirection === undefined ? `title-${fromTrigger}-${movie.id}-details` : undefined}
                                initial={isFromOverlay && (!showActions || backdropSlideDirection !== undefined) ? { opacity: 0, y: 16 } : undefined}
                                animate={isFromOverlay && (!showActions || backdropSlideDirection !== undefined) ? { opacity: 1, y: 0 } : undefined}
                                transition={{ duration: 0.25, ease: 'easeOut' }}
                                className="flex w-full flex-col items-center gap-4"
                            >
                                {tagline && (
                                    <p className="max-w-full leading-8 italic text-foreground">
                                        {tagline}
                                    </p>
                                )}

                                <div className="flex w-full *:max-w-2xl gap-6 justify-center">
                                    <div className="flex flex-col items-center justify-center gap-5">
                                        <p className="line-clamp-2 min-h-16 max-w-full leading-8 text-foreground">
                                            {movie.overview}
                                        </p>
                                    </div>
                                    <div className="col-start-3 flex min-h-12 flex-col justify-center gap-2 self-center">
                                        {directors.length > 0 && (
                                            <div>
                                                <span className="opacity-50">Directed by </span>
                                                {directors
                                                    .slice(0, Math.min(3, directors.length))
                                                    .map((d) => d.name)
                                                    .join(' • ')}
                                            </div>
                                        )}
                                        {(cast || []).length > 0 && (
                                            <div>
                                                <span className="opacity-50">Starring </span>
                                                {(cast || [])
                                                    .slice(0, Math.min(3, (cast || []).length))
                                                    .map((d) => d.name)
                                                    .join(', ')}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </motion.div>

                            </motion.div>
                        )}
                    </AnimatePresence>

                    {children}
                </div>
            </div>
        </motion.div>
    )
}
