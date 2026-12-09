import { useNavigate, useSearch } from '@tanstack/react-router'
import { cn } from 'cn'
import { AnimatePresence, motion, useMotionValueEvent, useScroll, useTransform } from 'motion/react'
import { useGetMovieById } from '../../api/generated/hooks/useGetMovieById'
import { ArrowLeft, Film, InfoIcon, PlayIcon, PlusIcon, RotateCcw, User } from 'lucide-react'
import { Field, FieldDescription, FieldGroup } from '#components/ui/field'
import { Label } from '#components/ui/label'
import { ScrollArea } from '#components/ui/scroll-area'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#components/ui/dialog'
import { useFocusable, FocusContext, SpatialNavigation, setFocus } from '#lib/spatial-navigation'
import { useEffect, useRef, useState } from 'react'
import { useDocumentTitle } from '#hooks/use-document-title'
import { getMovieWatchProgressQueryOptions } from '../../api/generated/hooks/useGetMovieWatchProgress'
import { formatDuration } from '../../utils/time'
import { formatBytes } from '../../utils/size'
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '#components/ui/carousel'
import { ChaptersSection } from '#components/mao/chapters-section'
import { CollectionMoviesRow } from '#components/mao/collections-section'
import { clearMovieItemClick, shouldAnimateFromMovieItem } from '#components/mao/movie-item'
import { useQuery } from '@tanstack/react-query'
import { FocusingButton } from '#components/focus-btn'
import { useIsWebOS } from '#lib/platform'


const viewportHeight = window.innerHeight;
const hideHeight = viewportHeight / 1.5;

export function TitlePreview() {
    const navigate = useNavigate();
    const { fromTrigger, title_id } = useSearch({
        from: '/_home'
    })

    const isTV = useIsWebOS();

    const scrollContainerRef = useRef<HTMLDivElement>(null);

    // Track scroll progress of the modal container
    const { scrollY } = useScroll({
        container: scrollContainerRef,
    });
    const [isScrolled, setIsScrolled] = useState(false);
    useMotionValueEvent(scrollY, 'change', (latest) => {
        setIsScrolled(latest > 0)
    })

    // Parallax: move image down at half the scroll speed (adjust [0, 500] -> [0, 200] to taste)
    const y = useTransform(scrollY, [0, 500], [0, 200]);
    // Slight scale-up (1.05 to 1.15) prevents empty gaps at the top/bottom edges while translating
    const scale = useTransform(scrollY, [0, 500], [1, 1.18]);
    const opacity = useTransform(scrollY, [0, hideHeight], [1, 0]);
    const overlayOpacity = useTransform(scrollY, [hideHeight, hideHeight * 1.01], [1, 0]);
    const filter = useTransform(
        scrollY,
        [0, hideHeight],
        (!isTV ? ['brightness(40%) blur(0px)', 'brightness(40%) blur(10px)'] :
            ['brightness(40%)', 'brightness(0%)']
        )
    );

    const id = title_id || 0

    const { data: progress } = useQuery(
        {
            ...getMovieWatchProgressQueryOptions({ path: { movieId: id } }),
            enabled: id > 0,
        }
    )

    const isFromOverlay = fromTrigger === 'home_collection' || fromTrigger === 'home_genre'
    const [shouldAnimateLayout] = useState(() => !isFromOverlay && shouldAnimateFromMovieItem(id, fromTrigger))
    const [isReady, setIsReady] = useState(!shouldAnimateLayout)
    const [infoOpen, setInfoOpen] = useState(false)
    const prevInfoOpenRef = useRef(false)

    const hasSavedProgress = Boolean(progress && !progress.completed && progress.position_seconds > 0)

    const { ref: titleFocusRef, focusKey: titleFocusKey } = useFocusable({
        focusKey: 'TITLE_PREVIEW',
        isFocusBoundary: true,
        focusable: false,
        trackChildren: true,
    })

    // const { ref: actionsRef, focusKey: actionsFocusKey, hasFocusedChild: actionsHasFocus } = useFocusable({
    //     focusKey: 'TITLE_ACTIONS',
    //     trackChildren: true,
    //     saveLastFocusedChild: true,
    // })

    const { data: movie } = useGetMovieById({
        path: { id: id }
    })

    useDocumentTitle(movie?.title || `Title ${id}`)

    const heroRef = useRef<HTMLDivElement | null>(null)
    const mountTimeRef = useRef(Date.now())

    const posterUrl = movie?.images.backdrop_url

    const directors = (movie?.crew || []).filter((c) => c.job.toLowerCase() === 'director')
    const logoUrl = movie?.images.logo_url

    useEffect(() => {
        const timer = setTimeout(() => {
            setFocus('TITLE_ACTION_PLAY')
        }, 50)
        return () => clearTimeout(timer)
    }, [id])

    useEffect(() => {
        if (!isReady) return
        const t1 = setTimeout(() => SpatialNavigation.updateAllLayouts(), 50)
        const t2 = setTimeout(() => SpatialNavigation.updateAllLayouts(), 450)
        return () => {
            clearTimeout(t1)
            clearTimeout(t2)
        }
    }, [isReady, id])

    const readyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(() => {
        clearMovieItemClick()
        if (!shouldAnimateLayout) return
        // Safety fallback if onLayoutAnimationComplete doesn't fire
        readyTimerRef.current = setTimeout(() => {
            setIsReady(true)
        }, 700)
        return () => {
            if (readyTimerRef.current) {
                clearTimeout(readyTimerRef.current)
                readyTimerRef.current = null
            }
        }
    }, [shouldAnimateLayout])

    const handleWrapperLayoutComplete = () => {
        if (!shouldAnimateLayout || isReady) return
        if (readyTimerRef.current) {
            clearTimeout(readyTimerRef.current)
        }
        readyTimerRef.current = setTimeout(() => {
            readyTimerRef.current = null
            setIsReady(true)
        }, 100)
    }

    const dialogViewportRef = useRef<HTMLDivElement | null>(null)

    // Norigin Spatial Navigation for Info Dialog Content
    const { ref: dialogContentRef } = useFocusable({
        focusKey: 'TITLE_INFO_CONTENT',
        isFocusBoundary: true,
        focusable: infoOpen,
        onArrowPress: (direction) => {
            const viewport = dialogViewportRef.current
            if (viewport) {
                if (direction === 'down') {
                    viewport.scrollBy({ top: 160, behavior: 'smooth' })
                    return false
                }
                if (direction === 'up') {
                    viewport.scrollBy({ top: -160, behavior: 'smooth' })
                    return false
                }
            }
            return false
        },
    })

    // When Info dialog opens, immediately focus the dialog content
    useEffect(() => {
        if (infoOpen) {
            const timer = setTimeout(() => {
                setFocus('TITLE_INFO_CONTENT')
                dialogViewportRef.current?.focus()
            }, 50)
            return () => clearTimeout(timer)
        }
    }, [infoOpen])

    // Dedicated keyboard/remote handler while Info dialog is open
    useEffect(() => {
        if (!infoOpen) return

        const handleDialogKeyDown = (e: KeyboardEvent) => {
            const keyCode = e.keyCode

            // WebOS Back button (461) or remote Escape (27)
            if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
                e.preventDefault()
                e.stopPropagation()
                setInfoOpen(false)
                return
            }

            // Remote ArrowUp / ArrowDown scrolling
            const viewport = dialogViewportRef.current
            if (viewport) {
                if (keyCode === 40 || e.key === 'ArrowDown' || e.key === 'Down') {
                    e.preventDefault()
                    viewport.scrollBy({ top: 160, behavior: 'smooth' })
                } else if (keyCode === 38 || e.key === 'ArrowUp' || e.key === 'Up') {
                    e.preventDefault()
                    viewport.scrollBy({ top: -160, behavior: 'smooth' })
                }
            }
        }

        window.addEventListener('keydown', handleDialogKeyDown, true)
        return () => window.removeEventListener('keydown', handleDialogKeyDown, true)
    }, [infoOpen])

    // Restore focus to Info button when Info dialog closes
    useEffect(() => {
        if (prevInfoOpenRef.current && !infoOpen) {
            setFocus('TITLE_ACTION_INFO')
        }
        prevInfoOpenRef.current = infoOpen
    }, [infoOpen])

    // Listen for mao:close-dialog event (e.g. Back button / Escape pressed while dialog open)
    useEffect(() => {
        const handleClose = () => {
            if (infoOpen) {
                setInfoOpen(false)
                return
            }
            if (history.length > 1) {
                history.back()
            } else {
                navigate({
                    to: '.',
                    search: (prev) => ({ ...prev, title_id: undefined, fromTrigger: undefined }),
                })
            }
        }
        window.addEventListener('mao:close-dialog', handleClose)
        return () => window.removeEventListener('mao:close-dialog', handleClose)
    }, [infoOpen, navigate])

    if (id === 0) {
        return null
    }

    return <FocusContext.Provider value={titleFocusKey}>
        <div
            ref={titleFocusRef}
            role={infoOpen ? undefined : 'dialog'}
            aria-modal={infoOpen ? undefined : 'true'}
            className={cn(
                'fixed top-0 left-0 h-screen w-screen box-border',
                'z-100',
                'bg-popover',
                'transition-[padding] duration-300 ease-out fade-in',
                "p-0"
            )}
        >
            {!isScrolled && (
                <FocusingButton
                    focusKey='TITLE_NAV_BACK'
                    onArrowPress={(direction) => {
                        if (direction === 'down') {
                            setFocus('TITLE_ACTION_PLAY');
                            return false;
                        }
                        return true;
                    }}
                    onClick={() => {
                        if (history.length > 0) {
                            history.back();
                        }
                        else {
                            navigate({
                                to: "/"
                            })
                        }
                    }} variant={'ghost'} size={'icon-lg'} className={'fixed top-8 left-8 z-100 drop-shadow-lg/75'}>
                    <ArrowLeft className='size-8' />
                </FocusingButton>
            )}
            <motion.div
                ref={scrollContainerRef}
                layoutId={(!shouldAnimateLayout || isReady) ? undefined : `title-${fromTrigger}-${id}-wrapper`}
                onLayoutAnimationComplete={handleWrapperLayoutComplete}
                className={cn(
                    'mx-auto w-full h-full min-h-full overflow-y-auto overflow-x-hidden scrollbar-none',
                    'bg-popover',
                    'max-w-full rounded-none border-0'
                )}
                onClick={(e) => {
                    e.stopPropagation();
                }}
            >
                <motion.div
                    id="title-hero-section"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ type: 'tween', duration: 0.3, ease: 'easeOut' }}
                    // overflow-hidden clips the scaled/translated image cleanly inside the hero bounds
                    className="h-screen min-h-0 w-full top-0 left-0 relative overflow-hidden"
                >
                    {posterUrl ? (
                        <motion.img
                            key={`title-${fromTrigger}-${movie.id}-backdrop`}
                            layoutId={isFromOverlay ? `title-${fromTrigger}-${movie.id}-backdrop` : undefined}
                            src={posterUrl}
                            alt={movie.title}
                            decoding="async"
                            style={{
                                y,
                                scale,
                                opacity,
                                filter,
                                objectPosition: 'top center'
                            }}
                            className="object-cover h-screen w-full max-h-full max-w-full will-change-transform"
                            loading="lazy"
                        />
                    ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center">
                            <Film className="h-10 w-10 text-zinc-600" />
                            <span className="mt-2 text-xs font-medium text-zinc-400">
                                {movie?.title}
                            </span>
                        </div>
                    )}
                    <motion.div
                        style={{ opacity: overlayOpacity }}
                        className="absolute top-0 h-screen w-full bg-linear-to-t from-popover to-50% to-transparent translate-z-0"
                    />
                    <AnimatePresence>
                        {
                            isReady &&
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ type: 'tween', duration: 0.25, ease: 'easeOut' }}
                                className='absolute top-0 h-full w-full drop-shadow-lg/50'
                            >
                                <div
                                    ref={heroRef}
                                    id="title-hero"
                                    data-hero="true"
                                    className={cn(
                                        'h-full max-w-500 mx-auto grid-cols-1 flex flex-col items-center justify-end gap-4 p-16 snap-start snap-always',
                                    )}
                                >
                                    <motion.div
                                        layout="position"
                                        layoutId={isFromOverlay && movie ? `title-${fromTrigger}-${movie.id}-info` : undefined}
                                        className="flex flex-col items-center gap-4"
                                    >
                                        <div className="row-start-2 row-end-3 flex items-center justify-center">
                                            {logoUrl ? (
                                                <img
                                                    alt={movie?.title}
                                                    className="max-h-36 max-w-md"
                                                    src={logoUrl}
                                                />
                                            ) : (
                                                <h1 className="max-w-1/2 text-5xl font-semibold">
                                                    {movie?.title}
                                                </h1>
                                            )}
                                        </div>
                                        <div className="row-start-3 space-y-5">
                                            <div className="flex items-center justify-center gap-2 text-foreground">
                                                {movie?.certification && (
                                                    <>
                                                        <span className="text-sm px-2 py-px bg-muted border border-foreground text-foreground rounded-sm font-semibold">
                                                            {movie?.certification}
                                                        </span>
                                                        {" • "}
                                                    </>
                                                )}
                                                {movie?.release_date && (
                                                    <span>{movie?.release_date.split('-')[0]} • </span>
                                                )}
                                                {movie?.runtime ? `${movie?.runtime} mins • ` : ''}
                                                <span>
                                                    {(movie?.genres || [])
                                                        .slice(0, Math.min(2, movie?.genres.length || 0))
                                                        .map((g) => g.name)
                                                        .join(' • ')}
                                                </span>
                                            </div>
                                            {
                                                movie?.tags && movie?.tags.length > 0 &&
                                                <div className="flex items-center justify-center gap-2">
                                                    {
                                                        movie?.tags.map((t) => {
                                                            return (
                                                                <span key={t} className="bg-foreground text-muted rounded-sm px-2 font-semibold">
                                                                    {t}
                                                                </span>)
                                                        })
                                                    }
                                                </div>
                                            }
                                        </div>
                                    </motion.div>
                                            <div
                                                className={
                                                    cn(
                                                        "flex items-center justify-center gap-4 pt-4",
                                                        "*:cursor-pointer [&>button]:hover:scale-105",
                                                        "*:scroll-my-4"
                                                    )
                                                }
                                            >
                                                <FocusingButton
                                                    focusKey={'TITLE_ACTION_PLAY'}
                                                    focusOnMount
                                                    onArrowPress={undefined}
                                                    onClick={() => {
                                                        navigate({
                                                            to: '/play',
                                                            search: { title_id: id, fromTrigger, from_start: false },
                                                        })
                                                    }}
                                                    size={'lg'}
                                                    blockScrollPosition={'end'}
                                                >
                                                    <PlayIcon className='fill-current' /> {hasSavedProgress ? 'Continue Watching' : 'Play'}
                                                </FocusingButton>
                                                <FocusingButton
                                                    size={'lg'}
                                                    variant={'outline'}
                                                    focusKey={'TITLE_ACTION_RESTART'}
                                                    className={cn(
                                                        !hasSavedProgress && "hidden"
                                                    )}
                                                    focusable={hasSavedProgress}
                                                    onArrowPress={undefined}
                                                    onClick={() => {
                                                        if (Date.now() - mountTimeRef.current < 400) return
                                                        navigate({
                                                            to: '/play',
                                                            search: { title_id: id, fromTrigger, from_start: true },
                                                        })
                                                    }}
                                                    blockScrollPosition={'end'}
                                                >
                                                    <RotateCcw className="h-5 w-5" /> Watch from Beginning
                                                </FocusingButton>
                                                <FocusingButton
                                                    focusKey={'TITLE_ACTION_PLUS'}
                                                    onArrowPress={undefined}
                                                    size={'icon-lg'}
                                                    variant={'outline'}
                                                    blockScrollPosition={'nearest'}
                                                >
                                                    <PlusIcon />
                                                </FocusingButton>
                                                <FocusingButton
                                                    focusKey={'TITLE_ACTION_INFO'}
                                                    onArrowPress={undefined}
                                                    size={'icon-lg'}
                                                    variant={'outline'}
                                                    onClick={() => setInfoOpen(true)}
                                                    blockScrollPosition={'end'}
                                                >
                                                    <InfoIcon />
                                                </FocusingButton>
                                                <Dialog open={infoOpen} onOpenChange={setInfoOpen}>
                                                    <DialogContent showCloseButton={false} className={'grid-rows-[auto_1fr] h-[85vh] w-full min-w-[50vw] bg-muted'}>
                                                        <DialogHeader className="shrink min-h-0 p-6">
                                                            <DialogTitle className={'text-2xl font-bold'}>
                                                                {movie?.title}
                                                            </DialogTitle>
                                                            <DialogDescription>
                                                                {(movie?.genres || []).map((g) => g.name).join(' • ')}
                                                            </DialogDescription>
                                                        </DialogHeader>
                                                        <div
                                                            ref={dialogContentRef}
                                                            tabIndex={-1}
                                                            className="h-full flex-1 min-h-0 overflow-hidden px-6 pb-6 outline-none"
                                                        >
                                                            <ScrollArea viewportRef={dialogViewportRef} className="h-full flex-1 overflow-y-auto pr-1 text-base">
                                                                <p>{movie?.overview}</p>
                                                                {movie?.release_date && (
                                                                    <div className="mt-2 flex items-center gap-1 text-muted-foreground">
                                                                        {new Date(movie?.release_date).toLocaleDateString('en-US', {
                                                                            month: 'short',
                                                                            day: '2-digit',
                                                                            year: 'numeric',
                                                                        })}
                                                                    </div>
                                                                )}
                                                                <div className="mt-4">
                                                                    <b className="text-lg scale-105">Information</b>
                                                                    <FieldGroup className="mt-3">
                                                                        <Field>
                                                                            <Label className="text-base">Release Date</Label>
                                                                            <FieldDescription className="text-base">
                                                                                {movie?.release_date
                                                                                    ? new Date(movie?.release_date).toLocaleDateString('en-US', {
                                                                                        month: 'short',
                                                                                        day: '2-digit',
                                                                                        year: 'numeric',
                                                                                    })
                                                                                    : 'N/A'}
                                                                            </FieldDescription>
                                                                        </Field>
                                                                        <Field>
                                                                            <Label className="text-base">Runtime</Label>
                                                                            <FieldDescription className="text-base">
                                                                                {movie?.runtime} mins
                                                                            </FieldDescription>
                                                                        </Field>
                                                                    </FieldGroup>
                                                                </div>

                                                                {/* Cast subsection in Information dialog */}
                                                                {(movie?.cast || []).length > 0 && (
                                                                    <div className="mt-6">
                                                                        <b className="text-lg">Cast Members</b>
                                                                        <div className="mt-3 grid grid-cols-2 gap-2.5 overflow-y-auto pr-1">
                                                                            {movie?.cast.slice(0, 16).map((c) => (
                                                                                <div
                                                                                    key={c.id}
                                                                                    className="flex items-center gap-2.5 rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-4"
                                                                                >
                                                                                    {c.profile_url ? (
                                                                                        <img
                                                                                            src={c.profile_url}
                                                                                            alt={c.name}
                                                                                            className="h-14 w-14 shrink-0 rounded-full object-cover"
                                                                                            loading="lazy"
                                                                                        />
                                                                                    ) : (
                                                                                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-500">
                                                                                            <User className="h-8 w-8" />
                                                                                        </div>
                                                                                    )}
                                                                                    <div className="min-w-0 flex-1">
                                                                                        <p className="truncate text-sm font-semibold text-zinc-200">
                                                                                            {c.name}
                                                                                        </p>
                                                                                        <p className="truncate text-sm text-zinc-400">{c.character}</p>
                                                                                    </div>
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                )}

                                                                {/* Media Sources & MediaInfo Badges */}
                                                                {(movie?.media_files || []).length > 0 && (
                                                                    <div className="mt-6">
                                                                        <div className="mb-4 flex items-center justify-between">
                                                                            <div>
                                                                                <h2 className="text-lg font-bold tracking-tight text-white">Media Sources</h2>
                                                                                <p className="mt-1 text-xs text-zinc-400">
                                                                                    {(movie?.media_files || []).length} physical file{(movie?.media_files || []).length > 1 ? 's' : ''} mapped to this movie
                                                                                </p>
                                                                            </div>
                                                                        </div>

                                                                        <div className="space-y-3">
                                                                            {(movie?.media_files || []).map((file) => (
                                                                                <div
                                                                                    key={file.id}
                                                                                    tabIndex={0}
                                                                                    className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-4 transition-colors hover:border-zinc-700"
                                                                                >
                                                                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                                                                        <div className="min-w-0 flex-1">
                                                                                            <p className="truncate font-semibold text-zinc-200 text-sm">
                                                                                                {file.file_name}
                                                                                            </p>
                                                                                            <p className="truncate font-mono text-xs text-zinc-500 mt-0.5">
                                                                                                {file.file_path}
                                                                                            </p>
                                                                                        </div>
                                                                                        <span className="shrink-0 font-mono text-xs text-zinc-400">
                                                                                            {formatBytes(file.file_size)}
                                                                                        </span>
                                                                                    </div>

                                                                                    {/* Stream Badges */}
                                                                                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                                                                                        {file.resolution_label && (
                                                                                            <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-300">
                                                                                                {file.resolution_label}
                                                                                            </span>
                                                                                        )}
                                                                                        {file.resolution && (
                                                                                            <span className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-xs font-mono text-zinc-300">
                                                                                                {file.resolution}
                                                                                            </span>
                                                                                        )}
                                                                                        {(file.video_codec || []).map((vt) => (
                                                                                            <span key={vt.id} className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-xs font-mono text-zinc-300">
                                                                                                {vt.codec}
                                                                                                {vt.bitrate ? ` • ${(vt.bitrate / 1000000).toFixed(1)} Mbps` : ''}
                                                                                            </span>
                                                                                        ))}
                                                                                        {file.hdr_format && file.hdr_format !== 'SDR' && (
                                                                                            <span className="rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 text-xs font-medium text-purple-300">
                                                                                                {file.hdr_format}
                                                                                            </span>
                                                                                        )}
                                                                                        {(file.audio_codec || []).map((at) => (
                                                                                            <span key={at.id} className="rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-300">
                                                                                                {at.codec} {at.channels ? `(${at.channels})` : ''}
                                                                                                {at.bitrate ? ` • ${(at.bitrate / 1000).toFixed(0)} kbps` : ''}
                                                                                            </span>
                                                                                        ))}
                                                                                        {file.duration_seconds ? (
                                                                                            <span className="rounded-md border border-zinc-700/60 bg-zinc-800/60 px-2 py-0.5 text-xs text-zinc-400">
                                                                                                {formatDuration(file.duration_seconds)}
                                                                                            </span>
                                                                                        ) : null}
                                                                                        <span className="rounded-md border border-zinc-700/60 bg-zinc-800/60 px-2 py-0.5 text-xs uppercase text-zinc-400">
                                                                                            {file.extension}
                                                                                        </span>
                                                                                    </div>
                                                                                </div>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </ScrollArea>
                                                        </div>
                                                    </DialogContent>
                                                </Dialog>
                                            </div>
                                    {movie?.tagline && (
                                        <p className="max-w-full leading-8 italic text-foreground">
                                            {movie?.tagline}
                                        </p>
                                    )}
                                    <div className="flex *:max-w-2xl gap-6 justify-center">
                                        <div className="flex flex-col items-center justify-center gap-5">
                                            <p className="line-clamp-2 max-w-full leading-8 text-foreground">
                                                {movie?.overview}
                                            </p>
                                        </div>
                                        <div className="col-start-3 flex flex-col gap-2 self-center">
                                            {directors.length > 0 && (
                                                <div>
                                                    <span className="opacity-50">Directed by </span>
                                                    {directors
                                                        .slice(0, Math.min(3, directors.length))
                                                        .map((d) => d.name)
                                                        .join(' • ')}
                                                </div>
                                            )}
                                            {(movie?.cast || []).length > 0 && (
                                                <div>
                                                    <span className="opacity-50">Starring </span>
                                                    {movie?.cast
                                                        .slice(0, Math.min(3, movie?.cast.length))
                                                        .map((d) => d.name)
                                                        .join(', ')}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        }
                    </AnimatePresence>
                </motion.div>

                {/* Bottom Section: Top Cast & Details (deferred until transition completes) */}
                <div className='*:max-w-500 *:mx-auto min-h-[20%] translate-z-0 -translate-y-1'>
                    {isReady && (
                        <div className="px-16 pb-20 pt-6 snap-start animate-in fade-in">
                            {/* Chapters Carousel */}
                            <ChaptersSection
                                chapters={movie?.media_files?.[0]?.chapters || []}
                                titleId={id}
                                key={`chapters-${id}`}
                                mediaFileId={movie?.media_files?.[0]?.id}
                                fromTrigger={fromTrigger}
                            />

                            {/* Collections */}
                            {(movie?.collections || []).map((col) => (
                                <CollectionMoviesRow
                                    key={`collection-${id}-${col.id}`}
                                    collectionId={col.id}
                                    fromTrigger={`title_${id}_collection`}
                                    excludeMovieId={id}
                                />
                            ))}

                            {/* Cast Carousel */}
                            {(movie?.cast || []).length > 0 && (
                                <div className="mb-12">
                                    <div className="mb-6 flex items-center justify-between">
                                        <div>
                                            <h2 className="text-2xl font-bold tracking-tight text-white">Cast</h2>
                                        </div>
                                    </div>

                                    <div className={cn(
                                        "relative",
                                    )}>
                                        <Carousel opts={{ align: 'start', dragFree: true }} className="w-full">
                                            <CarouselContent className="ml-4 py-3">
                                                {movie?.cast.slice(0, 24).map((member) => (
                                                    <CarouselItem
                                                        key={member.id}
                                                        className="basis-36 pl-4 sm:basis-40 md:basis-44"
                                                    >
                                                        <div className="group flex flex-col" tabIndex={0}>
                                                            <div className="relative aspect-2/3 w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 shadow-md transition-all duration-300 group-hover:scale-105 group-hover:border-zinc-700">
                                                                {member.profile_url ? (
                                                                    <img
                                                                        src={member.profile_url}
                                                                        alt={member.name}
                                                                        className="h-full w-full object-cover transition-opacity duration-300"
                                                                        loading="lazy"
                                                                    />
                                                                ) : (
                                                                    <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 text-zinc-600">
                                                                        <User className="h-10 w-10 stroke-1 text-zinc-500" />
                                                                        <span className="mt-2 px-2 text-center text-xs text-zinc-500">
                                                                            No Photo
                                                                        </span>
                                                                    </div>
                                                                )}
                                                            </div>
                                                            <div className="mt-2.5 px-0.5">
                                                                <p className="truncate text-sm font-medium text-zinc-100 transition-colors group-hover:text-amber-400">
                                                                    {member.name}
                                                                </p>
                                                                <p className="truncate text-xs text-zinc-400">
                                                                    {member.character}
                                                                </p>
                                                            </div>
                                                        </div>
                                                    </CarouselItem>
                                                ))}
                                            </CarouselContent>
                                            <CarouselPrevious className="-left-5 hidden border-zinc-700 bg-zinc-900/90 text-white hover:bg-zinc-800 md:flex" />
                                            <CarouselNext className="-right-5 hidden border-zinc-700 bg-zinc-900/90 text-white hover:bg-zinc-800 md:flex" />
                                        </Carousel>
                                    </div>
                                </div>
                            )}

                            {/* Raw JSON Debug/Inspector */}
                            {
                                false &&
                                <details className="rounded-xl border border-zinc-800/60 bg-zinc-950/60 p-4">
                                    <summary className="cursor-pointer text-xs font-mono text-zinc-500 hover:text-zinc-300">
                                        Raw Movie Metadata (Click to expand)
                                    </summary>
                                    <pre className="mt-3 max-h-96 overflow-auto text-xs text-zinc-400">
                                        {JSON.stringify(movie, null, 2)}
                                    </pre>
                                </details>
                            }
                        </div>
                    )}
                </div>
            </motion.div>
        </div>
    </FocusContext.Provider>
}
