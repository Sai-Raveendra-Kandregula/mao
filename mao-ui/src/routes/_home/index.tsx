import { createFileRoute, useNavigate, useSearch } from '@tanstack/react-router'
import { useState, useEffect, useMemo, Fragment, type ReactNode } from 'react'
import {
  Clock,
  Calendar,
  Sparkles,
  Play,
  Film,
  Heart,
  RotateCcw,
} from 'lucide-react'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
} from '#components/ui/carousel'
import { useGetMovies } from '../../api/generated/hooks/useGetMovies'
import { useGetGenres } from '../../api/generated/hooks/useGetGenres'
import { useGetWatchProgress } from '../../api/generated/hooks/useGetWatchProgress'
import { useGetRecommendedMovies } from '../../api/generated/hooks/useGetRecommendedMovies'
import type { WatchProgressItem } from '../../api/generated/types/WatchProgressItem'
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

  const defaultHeroMovie = recentlyAdded[0] || recentlyReleased[0] || topRated[0] || null
  const featuredMovie = defaultHeroMovie

  const isInitialLoading = isRecentlyAddedLoading && recentlyAdded.length === 0
  const hasAnyMovies =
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
  const { title_id: openTitleId, collection_id: openCollectionId, genre_name: openGenre } = useSearch({ from: '/_home' })
  useEffect(() => {
    if (isReady && savedFocus && !openTitleId && !openCollectionId && !openGenre) {
      const timer = setTimeout(() => {
        if (doesFocusableExist(savedFocus)) {
          setFocus(savedFocus)
          clearSavedHomeScroll()
        }
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [isReady, savedFocus, openTitleId, openCollectionId, openGenre, collectionsData])

  useEffect(() => {
    setHeaderType('floating')
    return () => {
      setHeaderType()
    }
  }, [setHeaderType])

  // Active movie for hero backdrop: either currently hovered card or first movie in library
  const backdropUrl = featuredMovie?.images?.backdrop_url || ''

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
        <main ref={homeFocusRef} className="relative z-10 grid grid-cols-1 gap-10 pt-24 pb-20">
          {/* Hero Spotlight Section */}
          {isReady && featuredMovie ? (
            <HeroSpotlight movie={featuredMovie} backdropUrl={backdropUrl} />
          ) : !isInitialLoading && !hasAnyMovies ? (
            <div className="mb-10 max-w-2xl min-h-[45vh] flex flex-col justify-end px-20">
              <h1 className="text-4xl font-bold md:text-5xl">Your Library is Empty</h1>
              <p className="mt-3 text-zinc-400">
                Get started by adding some media folders.
              </p>
            </div>
          ) : (
            <div className="mb-10 min-h-[45vh]" />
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
            className="relative min-w-0 min-h-[2200px]"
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
      </FocusContext.Provider>
    </>
  )

  if (isTV) {
    return (
      <div
        id="home-scroll-container"
        className={cn(
          "relative h-screen w-full overflow-y-auto overflow-x-hidden text-white scrollbar-none transform-gpu",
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
        "relative h-screen w-full overflow-x-hidden text-white",
      )}
    >
      {content}
    </ScrollArea>
  )
}


function ContinueWatchingSection({ items }: { items: WatchProgressItem[] }) {
  const { ref: sectionRef, focusKey } = useFocusable({
    focusKey: 'SECTION_CONTINUE_WATCHING',
    saveLastFocusedChild: true,
    trackChildren: true,
  })

  return (
    <FocusContext.Provider value={focusKey}>
      <section ref={sectionRef} className="pt-2 min-w-0 overflow-x-visible *:px-8 lg:*:px-16">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4 px-8 lg:px-16">
          <div className="flex items-center gap-3">
            <Play className="h-5 w-5 text-amber-400" />
            <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
              Continue Watching
            </h2>
          </div>
        </div>

        <div className="relative w-full px-0!">
          <Carousel
            opts={{
              align: 'start',
              dragFree: true,
              watchFocus: false,
            }}
            className="w-full max-w-screen"
          >
            <CarouselContent className="py-4 overflow-visible first:ml-8 after:block after:w-8 after:shrink-0 lg:after:w-16">
              {items.map((item) => (
                <ContinueWatchingItem key={`${item.movie_id}-${item.media_file_id}`} item={item} />
              ))}
            </CarouselContent>
          </Carousel>
        </div>
      </section>
    </FocusContext.Provider>
  )
}

function formatTimeRemaining(remainingSeconds: number) {
  if (remainingSeconds <= 0) return '0m left'
  const totalMins = Math.ceil(remainingSeconds / 60)
  const hrs = Math.floor(totalMins / 60)
  const mins = totalMins % 60
  if (hrs > 0) {
    return mins > 0 ? `${hrs}h ${mins}m left` : `${hrs}h left`
  }
  return `${mins}m left`
}

function ContinueWatchingItem({ item }: { item: WatchProgressItem }) {
  const navigate = useNavigate()
  const percent = Math.min(100, Math.round((item.position_seconds / (item.duration_seconds || 1)) * 100))
  const remainingSeconds = Math.max(0, (item.duration_seconds || 0) - (item.position_seconds || 0))
  const timeLeft = formatTimeRemaining(remainingSeconds)

  const { ref, focused } = useFocusable({
    focusKey: `CONTINUE_WATCHING_${item.movie_id}`,
    onEnterPress: () => {
      navigate({
        to: '/play',
        search: {
          title_id: item.movie_id,
          mediaId: item.media_file_id ?? undefined,
          audio: item.audio_track_id ?? undefined,
          sub: item.subtitle_track_id ?? undefined,
          from_start: false,
        },
      })
    },
  })

  useEffect(() => {
    if (focused && ref.current) {
      ref.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'start',
      })
    }
  }, [focused, ref])

  return (
    <CarouselItem
      className={cn(
        "basis-45 pl-8 sm:basis-55 md:basis-65 lg:basis-75",
        "hover:scale-104 focus-within:scale-104",
        "transition-transform duration-150 ease-out will-change-transform transform-gpu"
      )}
    >
      <div
        ref={ref}
        tabIndex={0}
        onClick={() => {
          navigate({
            to: '/play',
            search: {
              title_id: item.movie_id,
              mediaId: item.media_file_id ?? undefined,
              audio: item.audio_track_id ?? undefined,
              sub: item.subtitle_track_id ?? undefined,
              from_start: false,
            },
          })
        }}
        className={cn(
          "group block select-none focus:outline-none! cursor-pointer",
          "scroll-ml-8 lg:scroll-ml-16 scroll-mr-8 lg:scroll-mr-16",
          "will-change-transform transition-transform duration-250 ease-out transform-gpu",
          "focus:scale-104"
        )}
      >
        <div
          className={cn(
            'relative aspect-2/3 w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900 shadow-sm',
            focused && 'border-4 border-white',
            'group-hover:border-4 group-hover:border-white',
            'group-focus:border-4 group-focus:border-white'
          )}
        >
          {item.poster_path ? (
            <img
              src={item.poster_path.startsWith('/images') ? item.poster_path : `/images${item.poster_path}`}
              alt={item.title || 'Movie'}
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center">
              <Film className="h-10 w-10 text-zinc-600" />
              <span className="mt-2 text-xs font-medium text-zinc-400">
                {item.title}
              </span>
            </div>
          )}

          {/* Play button overlay */}
          <div className={cn(
            "absolute inset-0 flex items-center justify-center bg-black/40 transition-opacity",
            focused ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          )}>
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-black shadow-lg">
              <Play className="h-5 w-5 fill-black ml-0.5" />
            </div>
          </div>

          {/* Progress bar at bottom */}
          <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-black/70 overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-all"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        {/* Movie Metadata Label below Poster */}
        <div className="mt-3 px-1">
          {/* <h3 className="truncate text-sm font-semibold text-zinc-100 transition-colors group-hover:text-amber-400">
            {item.title}
          </h3> */}
          <div className="mt-0.5 flex items-center justify-between text-xs text-zinc-400">
            <span>{timeLeft}</span>
            {/* {item.release_date && <span>{item.release_date.split('-')[0]}</span>} */}
          </div>
        </div>
      </div>
    </CarouselItem>
  )
}
