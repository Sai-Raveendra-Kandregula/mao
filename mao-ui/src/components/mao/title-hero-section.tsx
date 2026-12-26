import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Film, Heart, InfoIcon, PlayIcon, PlusIcon, RotateCcw, ThumbsDown, ThumbsUp } from 'lucide-react'
import { AnimatePresence, motion, useIsPresent, useMotionValue, useTransform, type MotionValue } from 'motion/react'
import { FocusingButton } from '#components/focus-btn'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '#components/ui/select'
import { MediaInfoTagList } from '#components/mao/media-info-tag'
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
import { usePlayTitle } from '../../utils/playback-helpers'
import { onMaoEvent } from '#lib/events'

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

interface VersionSelectControlProps {
    mediaFiles: Array<{
        id: number
        label?: string | null
        resolution_label?: string | null
        resolution?: string | null
        file_name: string
    }>
    selectedMediaId?: number
    onSelectMediaId: (id: number) => void
    onOpenChange?: (open: boolean) => void
}

function VersionSelectControl({
    mediaFiles,
    selectedMediaId,
    onSelectMediaId,
    onOpenChange,
}: VersionSelectControlProps) {
    const [open, setOpen] = useState(false)
    const triggerRef = useRef<HTMLButtonElement>(null)

    useEffect(() => {
        onOpenChange?.(open)
        return () => {
            onOpenChange?.(false)
        }
    }, [open, onOpenChange])

    const updateOpen = (next: boolean | ((prev: boolean) => boolean)) => {
        setOpen(next)
    }

    useEffect(() => {
        if (!open) return
        const closeAndRefocus = () => {
            updateOpen(false)
            setFocus('TITLE_ACTION_VERSION')
            triggerRef.current?.focus({ preventScroll: true })
        }
        return onMaoEvent('mao:close-dialog', closeAndRefocus)
    }, [open])

    const { ref, focused } = useFocusable<HTMLDivElement>({
        focusKey: 'TITLE_ACTION_VERSION',
        onEnterPress: () => {
            updateOpen((prev) => !prev)
        },
        onFocus: () => {
            triggerRef.current?.focus({ preventScroll: true })
        },
        onBlur: () => {
            updateOpen(false)
        },
    })

    const formatVersionLabel = (f: VersionSelectControlProps['mediaFiles'][number]) =>
        f.label
            ? `${f.label} (${f.resolution_label || f.resolution || 'Original'})`
            : `${f.resolution_label || f.resolution || 'Original'} - ${f.file_name}`

    const selectedMediaFile = mediaFiles.find((f) => f.id === selectedMediaId) ?? mediaFiles[0]
    const selectedVersionLabel = selectedMediaFile ? formatVersionLabel(selectedMediaFile) : 'Select version'

    return (
        <div
            ref={ref}
            tabIndex={-1}
            onBlur={(e) => {
                const next = e.relatedTarget as Node | null
                const popup = document.querySelector('[data-slot="select-content"]')
                if (!e.currentTarget.contains(next) && (!popup || !popup.contains(next))) {
                    updateOpen(false)
                }
            }}
            className={cn(
                'rounded-full',
                focused && 'ring-2 ring-white'
            )}
        >
            <Select
                open={open}
                onOpenChange={updateOpen}
                value={selectedMediaId !== undefined ? String(selectedMediaId) : undefined}
                onValueChange={(val) => {
                    if (val) onSelectMediaId(Number(val))
                    updateOpen(false)
                }}
            >
                <SelectTrigger
                    ref={triggerRef}
                    aria-label="Select version"
                    data-mao-scroll-preference-block="end"
                    className="h-14! max-w-64 rounded-full! border border-border bg-muted/70 px-6 text-base font-semibold text-foreground hover:bg-muted dark:border-foreground/30 dark:bg-muted dark:hover:bg-muted/80"
                >
                    <SelectValue placeholder="Select version">
                        {selectedVersionLabel}
                    </SelectValue>
                </SelectTrigger>
                <SelectContent
                    align="start"
                    alignItemWithTrigger={false}
                    sideOffset={8}
                    className="min-w-72 rounded-2xl border border-white/15 bg-zinc-950/95 p-1.5 text-white shadow-2xl backdrop-blur-xl"
                >
                    {mediaFiles.map((f) => (
                        <SelectItem
                            key={f.id}
                            value={String(f.id)}
                            className="cursor-pointer rounded-xl px-3.5 py-2.5 pr-9 text-sm font-medium text-zinc-200 transition-colors hover:bg-white/10 focus:bg-white/15 focus:text-white data-highlighted:bg-white/15 data-highlighted:text-white data-selected:font-semibold data-selected:text-white"
                        >
                            {formatVersionLabel(f)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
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
    onPlus?: () => void
    onInfo?: () => void
    onSubDialogOpenChange?: (open: boolean) => void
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
    onPlus,
    onInfo,
    onSubDialogOpenChange,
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
    const [versionSelectOpen, setVersionSelectOpen] = useState(false)
    const reactionContainerRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        onSubDialogOpenChange?.(reactionOpen || versionSelectOpen)
    }, [reactionOpen, versionSelectOpen, onSubDialogOpenChange])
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
        const handleCloseDialog = () => {
            setReactionOpen(false)
            setFocus('TITLE_ACTION_REACTION')
        }
        window.addEventListener('pointerdown', handlePointerDown)
        window.addEventListener('keydown', handleKeyDown, true)
        const diag_cleanup = onMaoEvent('mao:close-dialog', handleCloseDialog)
        return () => {
            window.removeEventListener('pointerdown', handlePointerDown)
            window.removeEventListener('keydown', handleKeyDown, true)
            diag_cleanup();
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
    const mediaFiles = hasFullDetails ? (movie.media_files ?? []) : []
    const [selectedMediaId, setSelectedMediaId] = useState<number | undefined>(() =>
        progress?.media_file_id && mediaFiles.some((f) => f.id === progress.media_file_id)
            ? progress.media_file_id
            : mediaFiles[0]?.id
    )

    useEffect(() => {
        if (mediaFiles.length === 0) {
            setSelectedMediaId(undefined)
            return
        }
        setSelectedMediaId((prev) => {
            if (prev !== undefined && mediaFiles.some((f) => f.id === prev)) {
                return prev
            }
            if (progress?.media_file_id && mediaFiles.some((f) => f.id === progress.media_file_id)) {
                return progress.media_file_id
            }
            return mediaFiles[0]?.id
        })
    }, [movie.id, mediaFiles, progress?.media_file_id])

    useEffect(() => {
        if (backdropSlideDirection !== undefined) return
        void SpatialNavigation.updateAllLayouts()
    }, [isProgressLoading, backdropSlideDirection, mediaFiles.length, hasSavedProgress])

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

    const { play } = usePlayTitle(movie.id)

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
                    <div className={cn('pointer-events-none absolute inset-0', isTV ? 'bg-black/60' : 'bg-black/40')} />
                </motion.div>
            )}
            <motion.div
                style={isTV ? undefined : { opacity: overlayOpacity }}
                className="pointer-events-none absolute top-0 h-screen w-full bg-linear-to-t from-popover via-popover/75 via-45% to-75% to-transparent translate-z-0"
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
                                className="flex w-full flex-col items-center gap-5"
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
                                                className="max-h-36 max-w-md object-contain drop-shadow-[0_4px_24px_rgba(0,0,0,0.85)]"
                                                src={logoUrl}
                                            />
                                        ) : (
                                            <h1 className="line-clamp-2 max-w-2xl text-center text-5xl font-semibold drop-shadow-lg">
                                                {movie.title}
                                            </h1>
                                        )}
                                    </div>
                                    <div className="space-y-3">
                                        <div className="flex min-h-6 items-center justify-center gap-2 text-foreground">
                                            {certification && (
                                                <>
                                                    <span className="rounded-sm border border-foreground/70 px-2 py-px text-sm font-semibold text-foreground">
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
                                        {
                                            !!!children &&
                                            <>
                                                <div className="flex min-h-6 flex-wrap items-center justify-center gap-3">
                                                    <MediaInfoTagList tags={tags} />
                                                </div>
                                                {tagline && (
                                                    <p className="max-w-full pt-1 text-center leading-8 italic text-foreground">
                                                        {tagline}
                                                    </p>
                                                )}
                                            </>
                                        }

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
                                                'w-full flex items-center justify-center',
                                                '*:scroll-my-4'
                                            )}
                                        >
                                            <div
                                                className={cn(
                                                    'flex w-full flex-wrap items-center justify-center gap-4',
                                                    directors.length > 0 || (cast || []).length > 0 ? 'max-w-6xl' : 'max-w-2xl'
                                                )}
                                            >
                                                {isProgressLoading ? (
                                                    <>
                                                        <div className="h-14 w-36 animate-pulse rounded-full bg-white/15" />
                                                        <div className="flex items-center gap-4">
                                                            <div className="size-14 animate-pulse rounded-full bg-white/15" />
                                                            <div className="size-14 animate-pulse rounded-full bg-white/15" />
                                                        </div>
                                                    </>
                                                ) : (
                                                    <>
                                                        <div className="flex flex-wrap items-center justify-center gap-4 *:cursor-pointer [&>button]:hover:scale-105">
                                                            <FocusingButton
                                                                focusKey="TITLE_ACTION_PLAY"
                                                                focusOnMount={focusPlayOnMount}
                                                                onArrowPress={undefined}
                                                                onClick={() => {
                                                                    play({ media_id: selectedMediaId, from_start: !hasSavedProgress, fromTrigger })
                                                                }}
                                                                size="lg"
                                                                blockScrollPosition="end"
                                                            >
                                                                <PlayIcon className="fill-current" />{' '}
                                                                {hasSavedProgress ? 'Continue Watching' :
                                                                    (progress?.completed ? 'Watch Again' : 'Play')}
                                                            </FocusingButton>
                                                            {!hasSavedProgress && mediaFiles.length > 1 && (
                                                                <VersionSelectControl
                                                                    mediaFiles={mediaFiles}
                                                                    selectedMediaId={selectedMediaId}
                                                                    onSelectMediaId={setSelectedMediaId}
                                                                    onOpenChange={setVersionSelectOpen}
                                                                />
                                                            )}
                                                            {
                                                                hasSavedProgress &&
                                                                <FocusingButton
                                                                    size="lg"
                                                                    variant="outline"
                                                                    focusKey="TITLE_ACTION_RESTART"
                                                                    onArrowPress={undefined}
                                                                    onClick={() => {
                                                                        play({ media_id: selectedMediaId, from_start: true, fromTrigger })
                                                                    }}
                                                                    blockScrollPosition="end"
                                                                >
                                                                    <RotateCcw className="h-5 w-5" /> Watch from Beginning
                                                                </FocusingButton>
                                                            }
                                                        </div>
                                                        <div className="flex items-center justify-center gap-4 *:cursor-pointer [&>button]:hover:scale-105">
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
                                                            <FocusingButton
                                                                focusKey="TITLE_ACTION_INFO"
                                                                onArrowPress={undefined}
                                                                size="icon-lg"
                                                                variant="outline"
                                                                aria-label="Title info"
                                                                onClick={onInfo}
                                                                blockScrollPosition="end"
                                                            >
                                                                <InfoIcon />
                                                            </FocusingButton>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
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
                                    <div
                                        className={cn(
                                            'flex w-full gap-10',
                                            directors.length > 0 || (cast || []).length > 0
                                                ? 'max-w-6xl justify-between'
                                                : 'max-w-2xl justify-center'
                                        )}
                                    >
                                        <div className="flex flex-1 max-w-2xl flex-col items-center justify-center gap-5">
                                            <p className={cn(
                                                !!children ? "line-clamp-3" : "line-clamp-5",
                                                "min-h-16 max-w-full leading-8 text-foreground")}>
                                                {movie.overview}
                                            </p>
                                        </div>
                                        {(directors.length > 0 || (cast || []).length > 0) && (
                                            <div className="flex max-w-xl min-h-12 flex-col justify-center gap-2 self-center">
                                                {directors.length > 0 && (
                                                    <div>
                                                        <span className="text-zinc-300">Directed by </span>
                                                        {directors
                                                            .slice(0, Math.min(3, directors.length))
                                                            .map((d) => d.name)
                                                            .join(' • ')}
                                                    </div>
                                                )}
                                                {(cast || []).length > 0 && (
                                                    <div>
                                                        <span className="text-zinc-300">Starring </span>
                                                        {(cast || [])
                                                            .slice(0, Math.min(3, (cast || []).length))
                                                            .map((d) => d.name)
                                                            .join(', ')}
                                                    </div>
                                                )}
                                            </div>
                                        )}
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
