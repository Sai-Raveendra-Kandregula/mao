import { createFileRoute, useSearch } from '@tanstack/react-router'
import { useState, useEffect, useMemo, Fragment, type ReactNode } from 'react'
import {
  Clock,
  Calendar,
  Sparkles,
  Heart,
  RotateCcw,
} from 'lucide-react'
import { useGetMovies } from '../../api/generated/hooks/useGetMovies'
import { useGetFeaturedMovies } from '../../api/generated/hooks/useGetFeaturedMovies'
import { useGetGenres } from '../../api/generated/hooks/useGetGenres'
import { useGetWatchProgress } from '../../api/generated/hooks/useGetWatchProgress'
import { useGetRecommendedMovies } from '../../api/generated/hooks/useGetRecommendedMovies'
import { useHeaderContext } from '../../context/header'
import { cn } from 'cn'
import { ScrollArea } from '#components/ui/scroll-area'
import { useIsWebOS } from '#lib/platform'
import { getSavedHomeScroll, clearSavedHomeScroll } from '#lib/scroll-memory'
import {
  useFocusable,
  FocusContext,
  setFocus,
  doesFocusableExist,
} from '#lib/spatial-navigation'
import { HeroSpotlight } from '../-home/spotlight'
import { MovieSection } from '#components/mao/movie-section'
import { CollectionsSection } from '#components/mao/collections-section'
import { ContinueWatchingSection } from '#components/mao/continue-watching-section'
import { GenresSection } from '#components/mao/genres-section'
import { useListCollections } from '../../api/generated/hooks/useListCollections'

export const Route = createFileRoute('/_home/')({
  component: RouteComponent,
})

function RouteComponent() {
  const { setType: setHeaderType } = useHeaderContext()
  const isTV = useIsWebOS()

  const {
    data: recentlyAdded = [],
    isLoading: isRecentlyAddedLoading,
    isError: isRecentlyAddedError,
    error: recentlyAddedError,
  } = useGetMovies({
    query: { sort: 'recently_added', limit: 15 },
  })

  const {
    data: recentlyReleased = [],
    isLoading: isRecentlyReleasedLoading,
  } = useGetMovies({
    query: { sort: 'recently_released', limit: 15 },
  })

  const {
    data: topRated = [],
    isLoading: isTopRatedLoading,
  } = useGetMovies({
    query: { sort: 'rating', limit: 15 },
  })

  const { data: featuredMovies = [] } = useGetFeaturedMovies({
    query: { limit: 15 },
  })

  const { data: genres = [] } = useGetGenres()

  const { data: watchProgress = [] } = useGetWatchProgress(
    { query: { limit: 10 } },
    { query: { refetchOnMount: 'always' } }
  )
  const inProgressList = watchProgress.filter(
    (item) => !item.completed && item.position_seconds > 0
  )

  const {
    data: recommendationsData,
    isLoading: isRecommendationsLoading,
  } = useGetRecommendedMovies(
    { query: { limit: 15 } },
    { query: { refetchOnMount: 'always' } }
  )
  const recommendedMovies = recommendationsData?.recommended ?? []
  const watchAgainMovies = recommendationsData?.watch_again ?? []

  const isInitialLoading = isRecentlyAddedLoading && recentlyAdded.length === 0
  const hasAnyMovies =
    featuredMovies.length > 0 ||
    recentlyAdded.length > 0 ||
    recentlyReleased.length > 0 ||
    topRated.length > 0

  const { focusKey: savedFocus } = getSavedHomeScroll()

  // Offload heavy curated sections from the first paint
  const [isReady, setIsReady] = useState(false)
  const { data: collectionsData } = useListCollections()

  // Mount below-the-fold content right after the first paint
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsReady(true)
    }, 60)
    return () => clearTimeout(timer)
  }, [])

  // Once rendered, focusable takes charge and restores card focus (only when overlays are closed)
  const { title_id: openTitleId, collection_id: openCollectionId, genre_name: openGenre, view_all_sort: openViewAllSort } = useSearch({ from: '/_home' })
  useEffect(() => {
    if (isReady && savedFocus && !openTitleId && !openCollectionId && !openGenre && !openViewAllSort) {
      const timer = setTimeout(() => {
        if (doesFocusableExist(savedFocus)) {
          setFocus(savedFocus)
          clearSavedHomeScroll()
        }
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [isReady, savedFocus, openTitleId, openCollectionId, openGenre, openViewAllSort, collectionsData])

  useEffect(() => {
    setHeaderType('floating')
    return () => {
      setHeaderType()
    }
  }, [setHeaderType])

  // Active movie backdrop URL not needed separately since HeroSpotlight manages featuredMovies

  const curatedSections = useMemo(() => {
    const sections: Array<{ key: string; title: string; component: ReactNode }> = []

    if (inProgressList.length > 0) {
      sections.push({
        key: 'SECTION_CONTINUE_WATCHING',
        title: 'Continue Watching',
        component: <ContinueWatchingSection items={inProgressList} />,
      })
    }

    if (recommendedMovies.length > 0) {
      sections.push({
        key: 'SECTION_RECOMMENDED_FOR_YOU',
        title: 'Recommended for You',
        component: (
          <MovieSection
            title="Recommended for You"
            icon={<Heart className="h-5 w-5 text-amber-400" />}
            movies={recommendedMovies}
            isLoading={isRecommendationsLoading}
          />
        ),
      })
    }

    if (watchAgainMovies.length > 0) {
      sections.push({
        key: 'SECTION_WATCH_AGAIN',
        title: 'Watch Again',
        component: (
          <MovieSection
            title="Watch Again"
            icon={<RotateCcw className="h-5 w-5 text-amber-400" />}
            movies={watchAgainMovies}
            isLoading={isRecommendationsLoading}
          />
        ),
      })
    }

    if (recentlyAdded.length > 0) {
      sections.push({
        key: 'SECTION_RECENTLY_ADDED',
        title: 'Recently Added',
        component: (
          <MovieSection
            title="Recently Added"
            icon={<Clock className="h-5 w-5 text-amber-400" />}
            movies={recentlyAdded}
            isLoading={isRecentlyAddedLoading}
            viewMoreSearch={{ sort: 'recently_added' }}
          />
        ),
      })
    }

    if (topRated.length > 0) {
      sections.push({
        key: 'SECTION_TOP_RATED',
        title: 'Top Rated',
        component: (
          <MovieSection
            title="Top Rated"
            icon={<Sparkles className="h-5 w-5 text-amber-400" />}
            movies={topRated}
            isLoading={isTopRatedLoading}
            viewMoreSearch={{ sort: 'rating' }}
            showRating
          />
        ),
      })
    }

    if (recentlyReleased.length > 0) {
      sections.push({
        key: 'SECTION_RECENTLY_RELEASED',
        title: 'Recently Released',
        component: (
          <MovieSection
            title="Recently Released"
            icon={<Calendar className="h-5 w-5 text-amber-400" />}
            movies={recentlyReleased}
            isLoading={isRecentlyReleasedLoading}
            viewMoreSearch={{ sort: 'recently_released' }}
          />
        ),
      })
    }

    if (collectionsData && collectionsData.length > 0) {
      sections.push({
        key: 'COLLECTIONS_SECTION',
        title: 'Collections',
        component: <CollectionsSection collections={collectionsData} fromTrigger="home_collection" />,
      })
    }

    if (genres.length > 0) {
      sections.push({
        key: 'GENRES_SECTION',
        title: 'Genres',
        component: <GenresSection genres={genres} fromTrigger="home_genre" />,
      })
    }

    return sections
  }, [
    inProgressList,
    recommendedMovies,
    watchAgainMovies,
    isRecommendationsLoading,
    recentlyAdded,
    isRecentlyAddedLoading,
    topRated,
    isTopRatedLoading,
    recentlyReleased,
    isRecentlyReleasedLoading,
    collectionsData,
    genres,
  ])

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

  const content = (
    <>
      <FocusContext.Provider value={homeFocusKey}>
        <div className="relative z-10 pb-20">
          <main ref={homeFocusRef} className="grid grid-cols-1 gap-3">
          {/* Hero Spotlight Section */}
          {isReady && featuredMovies.length > 0 ? (
            <HeroSpotlight movies={featuredMovies} />
          ) : !isInitialLoading && !hasAnyMovies ? (
            <div className="mb-10 pt-24 max-w-2xl min-h-[45vh] flex flex-col justify-end px-20">
              <h1 className="text-4xl font-bold md:text-5xl">Your Library is Empty</h1>
              <p className="mt-3 text-zinc-400">
                Get started by adding some media folders.
              </p>
            </div>
          ) : (
            <div className="h-[66vh] min-h-[460px] max-h-[700px]" />
          )}

          {/* Error State */}
          {isRecentlyAddedError && (
            <div className="my-4 mx-20 rounded-xl border border-rose-900/50 bg-rose-950/20 p-4 text-center text-sm text-rose-300">
              Failed to load movies from backend cache.{' '}
              {(recentlyAddedError as any)?.data?.error || recentlyAddedError?.message}
            </div>
          )}

          {/* Curated Sections Container with Pre-allocated Space */}
          <div
            className="relative z-10 min-w-0 min-h-[2200px]"
            style={{
              containIntrinsicSize: '1px 2200px',
              contentVisibility: isReady ? 'visible' : 'auto',
            }}
          >
            {isReady && (
              <div className="flex flex-col gap-10 animate-home-fade-in">
                {curatedSections.map((section) => (
                  <Fragment key={section.key}>{section.component}</Fragment>
                ))}
              </div>
            )}
          </div>
          </main>
        </div>
      </FocusContext.Provider>
    </>
  )

  if (isTV) {
    return (
      <div
        id="home-scroll-container"
        className={cn(
          "relative h-screen w-full overflow-y-auto overflow-x-hidden bg-popover text-white scrollbar-none transform-gpu",
        )}
      >
        {content}
      </div>
    )
  }

  return (
    <ScrollArea
      id="home-scroll-container"
      viewportClassName="scroll-auto"
      className={cn(
        "relative h-screen w-full overflow-x-hidden bg-popover text-white",
      )}
    >
      {content}
    </ScrollArea>
  )
}
