import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState, useEffect, useRef, useLayoutEffect, useMemo } from 'react'
import {
  Clock,
  Calendar,
  Sparkles,
  Compass,
  ChevronRight,
  Play,
  Film,
} from 'lucide-react'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
} from '#components/ui/carousel'
import { useGetMovies } from '../api/generated/hooks/useGetMovies'
import { useGetGenres } from '../api/generated/hooks/useGetGenres'
import { useGetWatchProgress } from '../api/generated/hooks/useGetWatchProgress'
import type { WatchProgressItem } from '../api/generated/types/WatchProgressItem'
import type { GetMoviesSortKey } from '../api/generated/types/GetMovies'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useHeaderContext } from '../context/header'
import { cn } from 'cn'
import type { MovieSummary } from '../api/generated/types/MovieSummary'
import { ScrollArea } from '#components/ui/scroll-area'
import { MovieItem } from '#components/mao/movie-item'
import { isWebOS, useIsWebOS } from '#lib/platform'
import { getSavedHomeScroll } from '#lib/scroll-memory'
import {
  useFocusable,
  FocusContext,
  setFocus,
  doesFocusableExist,
} from '#lib/spatial-navigation'
import { HeroSpotlight } from './-home/spotlight'

export const Route = createFileRoute('/')({
  component: Index,
})

function Index() {
  useDocumentTitle('Mao')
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
  const [selectedGenres, setSelectedGenres] = useState<string[]>([])

  useEffect(() => {
    if (selectedGenres.length === 0 && genres.length > 0) {
      setSelectedGenres([genres[0]])
    }
  }, [genres, selectedGenres.length])

  const {
    data: genreMovies = [],
    isLoading: isGenreMoviesLoading,
  } = useGetMovies({
    query: {
      genre: selectedGenres.length > 0 ? selectedGenres : undefined,
      sort: 'rating',
      limit: 15,
    },
  })

  const { data: watchProgress = [] } = useGetWatchProgress(
    { query: { limit: 10 } },
    { query: { refetchOnMount: 'always' } }
  )
  const inProgressList = watchProgress.filter(
    (item) => !item.completed && item.position_seconds > 0
  )

  const defaultHeroMovie = recentlyAdded[0] || recentlyReleased[0] || topRated[0] || null
  const featuredMovie = defaultHeroMovie

  const isInitialLoading = isRecentlyAddedLoading && recentlyAdded.length === 0
  const hasAnyMovies =
    recentlyAdded.length > 0 ||
    recentlyReleased.length > 0 ||
    topRated.length > 0

  const { scrollTop: savedScroll, focusKey: savedFocus } = getSavedHomeScroll()

  // Offload heavy curated sections from the first paint
  const [isReady, setIsReady] = useState(false)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)

  // Attach ref and restore scroll position immediately before paint
  const setScrollRef = (el: HTMLDivElement | null) => {
    scrollContainerRef.current = el
    if (el && savedScroll > 0) {
      el.scrollTop = savedScroll
    }
  }

  // Restore scroll position synchronously before browser paint
  useLayoutEffect(() => {
    if (savedScroll > 0) {
      const el = scrollContainerRef.current || document.getElementById('home-scroll-container')
      if (el) {
        el.scrollTop = savedScroll
      }
    }
  }, [savedScroll])

  // Mount below-the-fold content right after the first paint
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsReady(true)
    }, 60)
    return () => clearTimeout(timer)
  }, [])

  // Re-verify and maintain scroll position when ready
  useEffect(() => {
    if (isReady && savedScroll > 0) {
      const el = scrollContainerRef.current || document.getElementById('home-scroll-container')
      if (el && Math.abs(el.scrollTop - savedScroll) > 5) {
        el.scrollTop = savedScroll
      }
    }
  }, [isReady, savedScroll])

  // Once rendered, focusable takes charge and restores card focus
  useEffect(() => {
    if (isReady && savedFocus) {
      const timer = setTimeout(() => {
        if (doesFocusableExist(savedFocus)) {
          setFocus(savedFocus)
        }
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [isReady, savedFocus])

  useEffect(() => {
    setHeaderType('floating')
    return () => {
      setHeaderType()
    }
  }, [setHeaderType])

  // Active movie for hero backdrop: either currently hovered card or first movie in library
  const backdropUrl = featuredMovie?.images?.backdrop_url || ''

  const sectionKeys = useMemo(() => {
    const keys: string[] = ['HERO_SPOTLIGHT']
    if (inProgressList.length > 0) {
      keys.push('SECTION_CONTINUE_WATCHING')
    }
    if (recentlyAdded.length > 0) {
      keys.push('SECTION_RECENTLY_ADDED')
    }
    if (recentlyReleased.length > 0) {
      keys.push('SECTION_RECENTLY_RELEASED')
    }
    if (topRated.length > 0) {
      keys.push('SECTION_TOP_RATED')
    }
    if (genreMovies.length > 0 || genres.length > 0) {
      keys.push('SECTION_DISCOVER_BY_GENRE')
    }
    return keys
  }, [inProgressList.length, recentlyAdded.length, recentlyReleased.length, topRated.length, genreMovies.length, genres.length])

  const { ref: homeFocusRef, focusKey: homeFocusKey } = useFocusable({
    focusKey: 'HOME_PAGE',
    isFocusBoundary: true,
    focusBoundaryDirections: ['up'],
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
              {/* Continue Watching Section */}
              {inProgressList.length > 0 && (
                <ContinueWatchingSection items={inProgressList} />
              )}

              {/* Recently Added Section */}
              <HomeMovieSection
                title="Recently Added"
                icon={<Clock className="h-5 w-5 text-amber-400" />}
                movies={recentlyAdded}
                isLoading={isRecentlyAddedLoading}
                viewMoreSearch={{ sort: 'recently_added' }}
              />

              {/* Recently Released Section */}
              <HomeMovieSection
                title="Recently Released"
                icon={<Calendar className="h-5 w-5 text-amber-400" />}
                movies={recentlyReleased}
                isLoading={isRecentlyReleasedLoading}
                viewMoreSearch={{ sort: 'recently_released' }}
              />

              {/* Top Rated Section */}
              <HomeMovieSection
                title="Top Rated"
                icon={<Sparkles className="h-5 w-5 text-amber-400" />}
                movies={topRated}
                isLoading={isTopRatedLoading}
                viewMoreSearch={{ sort: 'rating' }}
                showRating
              />

              {/* Discover by Genre Section */}
              <HomeMovieSection
                title="Discover by Genre"
                icon={<Compass className="h-5 w-5 text-amber-400" />}
                movies={genreMovies}
                isLoading={isGenreMoviesLoading}
                viewMoreSearch={selectedGenres.length > 0 ? { genre: selectedGenres } : undefined}
              >
                {/* Genre Pills */}
                {genres.length > 0 && (
                  <GenrePillsContainer
                    genres={genres}
                    selectedGenres={selectedGenres}
                    onToggleGenre={(genre) => {
                      setSelectedGenres((prev) => {
                        const exists = prev.includes(genre)
                        if (exists) {
                          if (prev.length === 1) return prev
                          return prev.filter((g) => g !== genre)
                        }
                        return [...prev, genre]
                      })
                    }}
                  />
                )}
              </HomeMovieSection>
            </div>
          )}
        </div>
      </main>
    </FocusContext.Provider>
  )

  if (isTV) {
    return (
      <div
        id="home-scroll-container"
        ref={setScrollRef}
        className="relative h-screen w-full overflow-y-auto overflow-x-hidden text-white scrollbar-none transform-gpu"
      >
        {content}
      </div>
    )
  }

  return (
    <ScrollArea
      id="home-scroll-container"
      viewportRef={setScrollRef}
      viewportClassName="scroll-auto"
      className="relative h-screen w-full overflow-x-hidden text-white"
    >
      {content}
    </ScrollArea>
  )
}

interface HomeMovieSectionProps {
  title: string
  icon: React.ReactNode
  movies: MovieSummary[]
  isLoading?: boolean
  showRating?: boolean
  viewMoreSearch?: {
    sort?: GetMoviesSortKey
    genre?: string[]
  }
  children?: React.ReactNode
}

function GenrePill({
  genre,
  isSelected,
  onToggle,
}: {
  genre: string
  isSelected: boolean
  onToggle: () => void
}) {
  const { ref, focused } = useFocusable({
    onEnterPress: onToggle,
  })

  useEffect(() => {
    if (focused && ref.current) {
      ref.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'nearest',
      })
    }
  }, [focused, ref])

  return (
    <button
      ref={ref}
      type="button"
      onClick={onToggle}
      className={cn(
        'shrink-0 cursor-pointer rounded-full px-3.5 py-1 text-xs font-medium transition-all duration-200 outline-none',
        isSelected
          ? 'bg-amber-400 text-black shadow-sm shadow-amber-400/20 font-semibold'
          : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700 hover:text-white',
        focused && 'ring-2 ring-white scale-105'
      )}
    >
      {genre}
    </button>
  )
}

function GenrePillsContainer({
  genres,
  selectedGenres,
  onToggleGenre,
}: {
  genres: string[]
  selectedGenres: string[]
  onToggleGenre: (genre: string) => void
}) {
  const { ref, focusKey } = useFocusable({
    focusKey: 'GENRE_PILLS',
    saveLastFocusedChild: true,
    trackChildren: true,
  })

  return (
    <FocusContext.Provider value={focusKey}>
      <div ref={ref} className="mb-3 flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
        {genres.map((genre) => (
          <GenrePill
            key={genre}
            genre={genre}
            isSelected={selectedGenres.includes(genre)}
            onToggle={() => onToggleGenre(genre)}
          />
        ))}
      </div>
    </FocusContext.Provider>
  )
}

function ViewMoreCard({
  viewMoreSearch,
  index: _index,
}: {
  viewMoreSearch: { sort?: GetMoviesSortKey; genre?: string[] }
  index?: number
}) {
  const navigate = useNavigate()
  const { ref, focused } = useFocusable({
    onEnterPress: () => {
      navigate({ to: '/library', search: viewMoreSearch })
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
      <Link
        ref={ref}
        to="/library"
        search={viewMoreSearch}
        className="group block h-full select-none outline-none! focus:outline-none"
      >
        <div
          className={cn(
            'relative aspect-2/3 w-full overflow-hidden rounded-2xl border-2 border-dashed border-zinc-800 bg-zinc-900/40 p-4',
            'flex flex-col items-center justify-center text-center gap-3 transition-colors duration-150',
            focused && 'border-4 border-solid border-white',
            'group-focus:border-4 group-focus:border-solid group-focus:border-white',
            'group-hover:border-4 group-hover:border-solid group-hover:border-white',
          )}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-400/10 text-amber-400 transition-transform duration-150 group-hover:scale-110 group-hover:bg-amber-400 group-hover:text-black">
            <ChevronRight className="h-6 w-6" />
          </div>
          <div>
            <span className="block text-sm font-semibold text-white group-hover:text-amber-400 transition-colors">
              View More
            </span>
            <span className="mt-0.5 block text-xs text-zinc-400">Explore All</span>
          </div>
        </div>
      </Link>
    </CarouselItem>
  )
}

function HomeMovieSection({
  title,
  icon,
  movies,
  isLoading,
  viewMoreSearch,
  showRating = false,
  children,
}: HomeMovieSectionProps) {
  const sectionFocusKey = `SECTION_${title.replace(/\s+/g, '_').toUpperCase()}`
  const { ref: sectionRef, focusKey } = useFocusable({
    focusKey: sectionFocusKey,
    saveLastFocusedChild: true,
    trackChildren: true,
  })

  if (!isLoading && movies.length === 0 && !children) {
    return null
  }

  return (
    <FocusContext.Provider value={focusKey}>
      <section ref={sectionRef} className="pt-2 min-w-0 overflow-x-visible *:px-8 lg:*:px-16">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4 px-8 lg:px-16">
          {!isWebOS() && viewMoreSearch ? (
            <Link
              to="/library"
              search={viewMoreSearch}
              className="group inline-flex items-center gap-2.5 text-white transition-colors hover:text-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-lg pr-2 py-0.5 cursor-pointer"
            >
              {icon}
              <h2 className="text-xl font-bold tracking-tight md:text-2xl">
                {title}
              </h2>
              <ChevronRight className="h-5 w-5 text-zinc-400 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-amber-400" />
            </Link>
          ) : (
            <div className="flex items-center gap-3">
              {icon}
              <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
                {title}
              </h2>
            </div>
          )}
        </div>

        {children}

        {/* Loading Skeleton */}
        {isLoading && (
          <div className="flex gap-4 overflow-hidden py-3">
            {[...Array(6)].map((_, i) => (
              <div
                key={i}
                className="aspect-2/3 w-40 shrink-0 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/60"
              />
            ))}
          </div>
        )}

        {/* Movie Carousel */}
        {!isLoading && movies.length > 0 && (
          <div className="relative w-full px-0!">
            <Carousel
              opts={{
                align: 'start',
                dragFree: true,
                watchFocus: false,
              }}
              className="w-full max-w-screen"
            >
              <CarouselContent className="py-4 overflow-visible first:ml-8 last:mr-8">
                {movies.map((movie, index) => (
                  <CarouselItem
                    key={movie.id}
                    className={cn(
                      "basis-45 pl-8 sm:basis-55 md:basis-65 lg:basis-75",
                      "hover:scale-104 focus-within:scale-104",
                      "transition-transform duration-150 ease-out will-change-transform transform-gpu"
                    )}
                  >
                    <MovieItem prefetch movie={movie} index={index} showRating={showRating} from={title} />
                  </CarouselItem>
                ))}

                {/* View More Card as Final Carousel Item */}
                {viewMoreSearch && (
                  <ViewMoreCard
                    viewMoreSearch={viewMoreSearch}
                    index={movies.length}
                  />
                )}
              </CarouselContent>
            </Carousel>
          </div>
        )}
      </section>
    </FocusContext.Provider>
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
            <CarouselContent className="py-4 overflow-visible first:ml-8 last:mr-8">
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
        to: '/library/title/$id/play',
        params: { id: String(item.movie_id) },
        search: {
          mediaId: item.media_file_id ?? undefined,
          t: item.position_seconds,
          audio: item.audio_track_id ?? undefined,
          sub: item.subtitle_track_id ?? undefined,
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
            to: '/library/title/$id/play',
            params: { id: String(item.movie_id) },
            search: {
              mediaId: item.media_file_id ?? undefined,
              t: item.position_seconds,
              audio: item.audio_track_id ?? undefined,
              sub: item.subtitle_track_id ?? undefined,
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
