import { useSearch } from '@tanstack/react-router'
import { useState, useEffect, useMemo, Fragment, type ReactNode } from 'react'
import { useGetHome } from '../../api/generated/hooks/useGetHome'
import type { CollectionSummary } from '../../api/generated/types/CollectionSummary'
import type { GetMoviesSortKey } from '../../api/generated/types/GetMovies'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'
import type { ShowSummary } from '../../api/generated/types/ShowSummary'
import { useHeaderContext } from '../../context/header'
import { cn } from 'cn'
import { getSavedHomeScroll, clearSavedHomeScroll } from '#lib/scroll-memory'
import {
  useFocusable,
  FocusContext,
  setFocus,
  doesFocusableExist,
  getCurrentFocusKey,
} from '#lib/spatial-navigation'
import { HeroSpotlight } from '../-home/spotlight'
import { MovieSection } from '#components/mao/movie-section'
import { ShowSection } from '#components/mao/show-section'
import { CollectionsSection } from '#components/mao/collections-section'
import { ContinueWatchingSection } from '#components/mao/continue-watching-section'
import { GenresSection } from '#components/mao/genres-section'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'

export function HomePage() {
  const { setType: setHeaderType } = useHeaderContext()

  const {
    data: homeData,
    isLoading: isHomeLoading,
    isError: isHomeError,
    error: homeError,
  } = useGetHome({
    query: { refetchOnMount: 'always' },
  })

  const featuredMovies = homeData?.featured ?? []
  const homeSections = homeData?.sections
  const isInitialLoading = isHomeLoading && !homeData
  const hasAnyMovies =
    featuredMovies.length > 0 ||
    Object.values(homeSections ?? {}).some((sec) => sec.items.length > 0)

  const { focusKey: savedFocus } = getSavedHomeScroll()

  // Offload heavy curated sections from the first paint
  const [isReady, setIsReady] = useState(false)

  // Mount below-the-fold content right after the first paint
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setIsReady(true)
    })
    return () => cancelAnimationFrame(raf)
  }, [])

  // Once rendered, focusable takes charge and restores card focus (only when overlays are closed)
  const { title_id: openTitleId, collection_id: openCollectionId, genre_name: openGenre, view_all_sort: openViewAllSort, } = useSearch({ from: '/_home' })


  // const isDialogOpen = () =>
  //   Boolean(
  //     document.querySelector(
  //       '[role="dialog"], [data-slot="dialog-content"], [data-slot="select-content"][data-open]'
  //     )
  //   )

  // useEffect(() => {
  //   if (
  //     // !isReady ||
  //     !homeSections ||
  //     openTitleId ||
  //     openCollectionId ||
  //     openGenre ||
  //     openViewAllSort ||
  //     openCollectionsAll ||
  //     isDialogOpen()
  //   ) {
  //     return
  //   }

  //   let rafId = requestAnimationFrame(() => {
  //     // One extra frame so newly mounted focusable children have registered with Norigin
  //     rafId = requestAnimationFrame(() => {
  //       if (isDialogOpen()) return

  //       if (savedFocus) {
  //         if (doesFocusableExist(savedFocus)) {
  //           void setFocus(savedFocus)
  //           clearSavedHomeScroll()
  //           return
  //         }
  //         clearSavedHomeScroll()
  //         if (doesFocusableExist('HERO_SPOTLIGHT')) {
  //           void setFocus('HERO_SPOTLIGHT')
  //         }
  //         return
  //       }

  //       const currentFocus = getCurrentFocusKey()
  //       if (
  //         (!currentFocus || currentFocus === 'SN:ROOT' || !doesFocusableExist(currentFocus)) &&
  //         doesFocusableExist('HERO_SPOTLIGHT')
  //       ) {
  //         void setFocus('HERO_SPOTLIGHT')
  //       }
  //     })
  //   })

  //   return () => cancelAnimationFrame(rafId)
  // }, [
  //   // isReady,
  //   savedFocus,
  //   openTitleId,
  //   openCollectionId,
  //   openGenre,
  //   openViewAllSort,
  //   openCollectionsAll,
  //   homeSections,
  // ])

  useEffect(() => {
    setHeaderType('floating')
    return () => {
      setHeaderType()
    }
  }, [setHeaderType])

  const curatedSections = useMemo(() => {
    if (!homeSections) return []
    const sortedEntries = Object.entries(homeSections).sort((a, b) => a[1].order - b[1].order)
    const sections: Array<{ key: string; title: string; component: ReactNode }> = []

    for (const [title, section] of sortedEntries) {
      if (!section.items || section.items.length === 0) continue

      if (section.item_type === 'show') {
        const showItems = section.items as ShowSummary[]
        sections.push({
          key: `SECTION_${title.toUpperCase().replace(/\s+/g, '_')}`,
          title,
          component: <ShowSection title={title} shows={showItems} />,
        })
        continue
      }

      if (section.item_type === 'title') {
        const movieItems = section.items as MovieSummary[]
        if (title === 'Continue Watching') {
          sections.push({
            key: 'SECTION_CONTINUE_WATCHING',
            title,
            component: <ContinueWatchingSection movies={movieItems} />,
          })
          continue
        }

        const sectionKey = `SECTION_${title.replace(/\s+/g, '_').toUpperCase()}`
        const sortKey = section.sort_key as GetMoviesSortKey | undefined
        sections.push({
          key: sectionKey,
          title,
          component: (
            <MovieSection
              title={title}
              movies={movieItems}
              viewMoreSearch={section.has_more && sortKey ? { sort: sortKey } : undefined}
              showRating={title === 'Top Rated'}
            />
          ),
        })
      } else if (section.item_type === 'collection') {
        sections.push({
          key: 'COLLECTIONS_SECTION',
          title,
          component: (
            <CollectionsSection
              collections={section.items as CollectionSummary[]}
              hasMore={section.has_more}
              fromTrigger="home_collection"
            />
          ),
        })
      } else if (section.item_type === 'genre') {
        sections.push({
          key: 'GENRES_SECTION',
          title,
          component: <GenresSection genres={section.items as string[]} fromTrigger="home_genre" />,
        })
      }
    }

    return sections
  }, [homeSections])

  const sectionKeys = useMemo(
    () => ['HERO_SPOTLIGHT', ...curatedSections.map((section) => section.key)],
    [curatedSections]
  )

  const { ref: homeFocusRef, focusKey: homeFocusKey } = useFocusable({
    focusKey: 'HOME_PAGE',
    focusable: !openTitleId,
    saveLastFocusedChild: true,
    trackChildren: true,
    nextFocusResolver: (direction, currentFocusKey, siblings) => {
      const currentIndex = sectionKeys.indexOf(currentFocusKey)
      if (currentIndex === -1) return null

      if (direction === 'down') {
        const nextKey = sectionKeys[currentIndex + 1]
        if (nextKey) {
          return siblings.find((s) => s.focusKey === nextKey) || null
        }
      } else if (direction === 'up') {
        const prevKey = sectionKeys[currentIndex - 1]
        if (prevKey) {
          return siblings.find((s) => s.focusKey === prevKey) || null
        }
      }
      return null
    },
  })

  return (
    <MaoScrollArea
      className={cn(
        "relative h-screen w-full overflow-x-hidden bg-popover text-white",
      )}
    >
      <FocusContext.Provider value={homeFocusKey}>
        <div className="relative z-10 pb-20">
          <main ref={homeFocusRef} className="grid grid-cols-1 gap-3">
            {/* Hero Spotlight Section */}
            {isReady && featuredMovies.length > 0 ? (
              <HeroSpotlight movies={featuredMovies} />
            ) : !isInitialLoading && !hasAnyMovies ? (
              <div className="mb-10 pt-24 max-w-2xl min-h-[45vh] flex flex-col justify-end px-8 lg:px-16">
                <h1 className="text-4xl font-bold md:text-5xl">Your Library is Empty</h1>
                <p className="mt-3 text-zinc-400">
                  Get started by adding some media folders.
                </p>
              </div>
            ) : (
              <div className="h-[66vh] min-h-[460px] max-h-[700px]" />
            )}

            {/* Error State */}
            {isHomeError && (
              <div className="my-4 mx-8 lg:mx-16 rounded-xl border border-rose-900/50 bg-rose-950/20 p-4 text-center text-sm text-rose-300">
                Failed to load movies from backend cache.{' '}
                {(homeError as any)?.data?.error || homeError?.message}
              </div>
            )}

            {/* Curated Sections Container with Pre-allocated Space */}
            <div
              className={cn(
                "relative z-10 min-w-0",
                !isReady && !isHomeError && "min-h-[2200px]"
              )}
              style={{
                containIntrinsicSize: !isReady && !isHomeError ? '1px 2200px' : undefined,
                contentVisibility: isReady ? 'visible' : 'auto',
              }}
            >
              {isReady && (
                <div className="flex flex-col gap-10 animate-home-fade-in">
                  {(curatedSections).map((section) => (
                    <Fragment key={section.key}>{section.component}</Fragment>
                  ))}
                </div>
              )}
            </div>
          </main>
        </div>
      </FocusContext.Provider>
    </MaoScrollArea>
  )
}
