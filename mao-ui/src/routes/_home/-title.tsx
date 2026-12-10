import { useNavigate, useSearch } from '@tanstack/react-router'
import { cn } from 'cn'
import { motion, useMotionValueEvent, useScroll } from 'motion/react'
import { useGetMovieById } from '../../api/generated/hooks/useGetMovieById'
import { SpatialNavigation, setFocus } from '#lib/spatial-navigation'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useDocumentTitle } from '#hooks/use-document-title'
import { ChaptersSection } from '#components/mao/chapters-section'
import { CollectionMoviesRow } from '#components/mao/collections-section'
import { CastCarousel } from '#components/mao/cast-carousel'
import { clearMovieItemClick, shouldAnimateFromMovieItem } from '#components/mao/movie-item'
import { OverlayContainer } from '#components/mao/overlay-container'
import { TitleHeroSection } from '#components/mao/title-hero-section'
import { TitleInfoDialog } from '#components/mao/title-info-dialog'

export function TitlePreview() {
    const navigate = useNavigate();
    const { fromTrigger, title_id } = useSearch({
        from: '/_home'
    })

    const scrollContainerRef = useRef<HTMLDivElement>(null);

    // Track scroll progress of the modal container
    const { scrollY } = useScroll({
        container: scrollContainerRef,
    });
    const [isScrolled, setIsScrolled] = useState(false);
    useMotionValueEvent(scrollY, 'change', (latest) => {
        setIsScrolled(latest > 0)
    })

    const id = title_id || 0

    const isFromOverlay = fromTrigger === 'home_collection' || fromTrigger === 'home_genre'
    const [shouldAnimateLayout] = useState(() => !isFromOverlay && shouldAnimateFromMovieItem(id, fromTrigger))
    const [isReady, setIsReady] = useState(!shouldAnimateLayout)
    const [infoOpen, setInfoOpen] = useState(false)

    // const { ref: actionsRef, focusKey: actionsFocusKey, hasFocusedChild: actionsHasFocus } = useFocusable({
    //     focusKey: 'TITLE_ACTIONS',
    //     trackChildren: true,
    //     saveLastFocusedChild: true,
    // })

    const { data: movie } = useGetMovieById({
        path: { id: id }
    })

    useDocumentTitle(movie?.title || `Title ${id}`)

    const mountTimeRef = useRef(Date.now())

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

    const handleClose = useCallback(() => {
        if (history.length > 0) {
            history.back()
        } else {
            navigate({
                to: '/',
            })
        }
    }, [navigate])

    const bottomSections = useMemo(() => {
        const chapters = movie?.media_files?.[0]?.chapters || []
        const collections = movie?.collections || []
        const cast = movie?.cast || []
        const sections: { key: string; fullBleed?: boolean; component: ReactNode }[] = []

        if (chapters.length > 0) {
            sections.push({
                key: 'CHAPTERS_SECTION',
                component: (
                    <ChaptersSection
                        chapters={chapters}
                        titleId={id}
                        mediaFileId={movie?.media_files?.[0]?.id}
                        fromTrigger={fromTrigger}
                    />
                ),
            })
        }

        for (const col of collections) {
            sections.push({
                key: `COLLECTION_ROW_${col.id}`,
                component: (
                    <CollectionMoviesRow
                        collectionId={col.id}
                        fromTrigger={`title_${id}_collection`}
                        excludeMovieId={id}
                    />
                ),
            })
        }

        if (cast.length > 0) {
            sections.push({
                key: 'TITLE_CAST_SECTION',
                fullBleed: true,
                component: <CastCarousel cast={cast} />,
            })
        }

        return sections
    }, [movie, id, fromTrigger])

    const sectionKeys = useMemo(
        () => ['TITLE_NAV_BACK', 'TITLE_ACTIONS', ...bottomSections.map((section) => section.key)],
        [bottomSections]
    )

    if (id === 0) {
        return null
    }

    return (
        <OverlayContainer
            focusKey="TITLE_PREVIEW"
            focusable={false}
            backFocusKey="TITLE_NAV_BACK"
            showBackButton={!isScrolled}
            isDialogActive={!infoOpen}
            nextFocusResolver={(direction, currentFocusKey, siblings) => {
                if (direction !== 'up' && direction !== 'down') return null
                const currentIndex = sectionKeys.indexOf(currentFocusKey)
                if (currentIndex === -1) return null

                if (direction === 'down') {
                    for (let i = currentIndex + 1; i < sectionKeys.length; i++) {
                        const match = siblings.find(
                            (s) => s.focusKey === sectionKeys[i] && s.focusable
                        )
                        if (match) return match
                    }
                    return null
                }

                for (let i = currentIndex - 1; i >= 0; i--) {
                    const match = siblings.find(
                        (s) => s.focusKey === sectionKeys[i] && s.focusable
                    )
                    if (match) return match
                }
                return null
            }}
            onBackArrowPress={(direction) => {
                if (direction === 'down') {
                    setFocus('TITLE_ACTION_PLAY')
                    return false
                }
                return true
            }}
            onClose={handleClose}
            className="box-border bg-popover transition-[padding] duration-300 ease-out fade-in p-0"
        >
            <motion.div
                ref={scrollContainerRef}
                layoutId={(!shouldAnimateLayout || isReady) ? undefined : `title-${fromTrigger}-${id}-wrapper`}
                onLayoutAnimationComplete={handleWrapperLayoutComplete}
                initial={!shouldAnimateLayout && !isFromOverlay ? { opacity: 0, y: 32 } : false}
                animate={{ opacity: 1, y: 0 }}
                exit={!shouldAnimateLayout && !isFromOverlay ? { opacity: 0, y: 20 } : { opacity: 0 }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
                className={cn(
                    'mx-auto w-full h-full min-h-full overflow-y-auto overflow-x-hidden scrollbar-none',
                    'bg-popover',
                    'max-w-full rounded-none border-0'
                )}
                onClick={(e) => {
                    e.stopPropagation();
                }}
            >
                {movie && (
                    <TitleHeroSection
                        movie={movie}
                        fromTrigger={fromTrigger}
                        isFromOverlay={isFromOverlay}
                        isReady={isReady}
                        animateFromBelow={!shouldAnimateLayout && !isFromOverlay}
                        scrollY={scrollY}
                        onPlay={() => {
                            navigate({
                                to: '/play',
                                search: { title_id: id, fromTrigger, from_start: false },
                            })
                        }}
                        onRestart={() => {
                            if (Date.now() - mountTimeRef.current < 400) return
                            navigate({
                                to: '/play',
                                search: { title_id: id, fromTrigger, from_start: true },
                            })
                        }}
                        onInfo={() => setInfoOpen(true)}
                    />
                )}
                <TitleInfoDialog open={infoOpen} onOpenChange={setInfoOpen} movie={movie} />

                {/* Bottom Section: Chapters, Collections & Cast (deferred until transition completes) */}
                <div className="min-h-[20%] translate-z-0 -translate-y-1">
                    {isReady && bottomSections.length > 0 && (
                        <div className="pb-20 pt-6 snap-start animate-in fade-in">
                            {bottomSections.map((section) => (
                                <Fragment key={section.key}>
                                    {section.fullBleed ? (
                                        section.component
                                    ) : (
                                        <div className="max-w-500 mx-auto px-8 lg:px-16">
                                            {section.component}
                                        </div>
                                    )}
                                </Fragment>
                            ))}
                        </div>
                    )}
                </div>
            </motion.div>
        </OverlayContainer>
    )
}
