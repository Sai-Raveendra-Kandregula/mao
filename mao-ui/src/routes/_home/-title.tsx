import { useNavigate, useSearch } from '@tanstack/react-router'
import { useScroll } from 'motion/react'
import { useGetMovieById } from '../../api/generated/hooks/useGetMovieById'
import { SpatialNavigation, setFocus } from '#lib/spatial-navigation'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useDocumentTitle } from '#hooks/use-document-title'
import { ChaptersSection } from '#components/mao/chapters-section'
import { CollectionMoviesRow } from '#components/mao/collections-section'
import { CastCarousel, CrewCarousel } from '#components/mao/cast-carousel'
import { MoreLikeThisRow, YouMayAlsoLikeRow } from '#components/mao/title-recommendation-rows'
import { OverlayContainer } from '#components/mao/overlay-container'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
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

    const id = title_id || 0

    const isFromOverlay = fromTrigger === 'home_collection' || fromTrigger === 'home_genre'
    const [infoOpen, setInfoOpen] = useState(false)
    const [heroSubDialogOpen, setHeroSubDialogOpen] = useState(false)
    const [stage, setStage] = useState(() => (isFromOverlay ? 2 : 0))

    useEffect(() => {
        if (isFromOverlay) {
            setStage(2)
            return
        }
        setStage(0)
        let innerTimer: ReturnType<typeof setTimeout> | undefined
        const rafId = requestAnimationFrame(() => {
            setStage(1)
            innerTimer = setTimeout(() => {
                setStage(2)
            }, 80)
        })
        return () => {
            cancelAnimationFrame(rafId)
            if (innerTimer !== undefined) {
                clearTimeout(innerTimer)
            }
        }
    }, [id, isFromOverlay])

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
        if (stage < 2) return
        const t1 = setTimeout(() => SpatialNavigation.updateAllLayouts(), 50)
        const t2 = setTimeout(() => SpatialNavigation.updateAllLayouts(), 350)
        return () => {
            clearTimeout(t1)
            clearTimeout(t2)
        }
    }, [id, stage])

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
        const crew = movie?.crew || []
        const sections: { key: string; fullBleed?: boolean; component: ReactNode; }[] = []

        if (chapters.length > 0) {
            sections.push({
                key: 'CHAPTERS_SECTION',
                fullBleed: true,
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
                fullBleed: true,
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

        if (crew.length > 0) {
            sections.push({
                key: 'TITLE_CREW_SECTION',
                fullBleed: true,
                component: <CrewCarousel crew={crew} />,
            })
        }

        if (id > 0) {
            sections.push({
                key: 'TITLE_MORE_LIKE_THIS',
                fullBleed: true,
                component: <MoreLikeThisRow titleId={id} />,
            })
            sections.push({
                key: 'TITLE_YOU_MAY_ALSO_LIKE',
                fullBleed: true,
                component: <YouMayAlsoLikeRow titleId={id} />,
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
            showBackButton={true}
            isDialogActive={!infoOpen && !heroSubDialogOpen}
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
            className="box-border bg-popover transition-[padding] duration-300 ease-out p-0"
        >
            <MaoScrollArea
                viewportRef={scrollContainerRef}
                className="mx-auto h-full w-full max-w-full bg-popover"
                contentClassName="min-h-full"
            >
                <div
                    onClick={(e) => {
                        e.stopPropagation();
                    }}
                >
                {movie && (
                    <TitleHeroSection
                        movie={movie}
                        fromTrigger={fromTrigger}
                        isFromOverlay={isFromOverlay}
                        isReady={stage >= 1}
                        scrollY={scrollY}
                        onPlay={(mediaId) => {
                            navigate({
                                to: '/play',
                                search: { title_id: id, mediaId, fromTrigger, from_start: false },
                            })
                        }}
                        onRestart={(mediaId) => {
                            if (Date.now() - mountTimeRef.current < 400) return
                            navigate({
                                to: '/play',
                                search: { title_id: id, mediaId, fromTrigger, from_start: true },
                            })
                        }}
                        onInfo={() => setInfoOpen(true)}
                        onSubDialogOpenChange={setHeroSubDialogOpen}
                    />
                )}
                {stage >= 2 && <TitleInfoDialog open={infoOpen} onOpenChange={setInfoOpen} movie={movie} />}

                {/* Bottom Section: Chapters, Collections & Cast */}
                <div className="min-h-[20%] translate-z-0 -translate-y-1">
                    {stage >= 2 && bottomSections.length > 0 && (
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
                </div>
            </MaoScrollArea>
        </OverlayContainer>
    )
}
