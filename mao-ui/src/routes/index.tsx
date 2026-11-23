import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, useEffect } from 'react'
import {
  Clock,
  Calendar,
  Sparkles,
  Compass,
  ChevronRight,
} from 'lucide-react'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '#components/ui/carousel'
import { useGetMovies } from '../api/generated/hooks/useGetMovies'
import { useGetGenres } from '../api/generated/hooks/useGetGenres'
import type { GetMoviesSortKey } from '../api/generated/types/GetMovies'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useHeaderContext } from '../context/header'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { AnimatePresence, motion } from 'motion/react'
import { cn } from 'cn'
import type { MovieSummary } from '../api/generated/types/MovieSummary'
import { ScrollArea } from '#components/ui/scroll-area'
import { MovieItem } from '#components/mao/movie-item'
import { isWebOS, useIsWebOS } from '#lib/platform'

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

  const defaultHeroMovie = recentlyAdded[0] || recentlyReleased[0] || topRated[0] || null

  const [featuredMovie] = useDebouncedValue(defaultHeroMovie, {
    wait: 1000,
  })

  const isInitialLoading = isRecentlyAddedLoading && recentlyAdded.length === 0
  const hasAnyMovies =
    recentlyAdded.length > 0 ||
    recentlyReleased.length > 0 ||
    topRated.length > 0

  useEffect(() => {
    setHeaderType('floating')
    return () => {
      setHeaderType()
    }
  }, [setHeaderType])

  useEffect(() => {
    setTimeout(() => {
      document.getElementById(`hero-section-${featuredMovie.id}`)?.focus()
    }, 1000)
  }, [featuredMovie])

  // Active movie for hero backdrop: either currently hovered card or first movie in library
  const backdropUrl = featuredMovie?.images?.backdrop_url || ''

  const content = (
    <>
      <main className="relative z-10 grid grid-cols-1 gap-10 pt-24 pb-20">
        {/* Hero Spotlight Section */}
        {!isInitialLoading && featuredMovie ? (
          <div className='w-full px-12'>
            <Link id={`hero-section-${featuredMovie.id}`} to='/library/title/$id' params={{id : featuredMovie.id.toString()}}
              autoFocus 
              tabIndex={1}
              className={cn(
                "mb-4 box-border w-full min-h-[65vh] flex flex-col justify-end p-12 relative",
                "rounded-xl overflow-hidden",
                "bg-linear-to-r from-25% from-black via-50% via-black/50 to-65% to-transparent"
              )}
            >
              <img 
                src={backdropUrl}
                decoding='async'
                loading='lazy'
                className='absolute -z-1 right-0 top-0 bottom-0 h-full w-3/4 object-cover'
                />

              <AnimatePresence mode='popLayout'>
                {featuredMovie.images?.logo_url ? (
                  <motion.img
                    key={featuredMovie.title}
                    src={featuredMovie.images.logo_url}
                    alt={featuredMovie.title}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.25, ease: 'easeOut' }}
                    className="my-5 max-h-26 max-w-xs object-contain object-left drop-shadow-xl md:max-h-32 md:max-w-md"
                  />
                ) : (
                  <motion.h1
                    key={featuredMovie.title}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.25, ease: 'easeOut' }}
                    className="my-4 text-4xl font-extrabold tracking-tight drop-shadow-md md:text-5xl lg:text-6xl">
                    {featuredMovie.title}
                  </motion.h1>
                )}
              </AnimatePresence>

              <p className="relative z-1 mt-4 line-clamp-3 max-w-2xl leading-relaxed text-zinc-300/90 text-sm md:text-base">
                {featuredMovie.overview}
              </p>
            </Link>
          </div>
        ) : !isInitialLoading && !hasAnyMovies ? (
          <div className="mb-10 max-w-xl min-h-[45vh] flex flex-col justify-end">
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
          <div className="my-4 rounded-xl border border-rose-900/50 bg-rose-950/20 p-4 text-center text-sm text-rose-300">
            Failed to load movies from backend cache.{' '}
            {(recentlyAddedError as any)?.data?.error || recentlyAddedError?.message}
          </div>
        )}

        {/* Curated Sections */}
        <div className="flex flex-col gap-10">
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
              <div className="mb-3 flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
                {genres.map((genre) => {
                  const isSelected = selectedGenres.includes(genre)
                  return (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => {
                        setSelectedGenres((prev) => {
                          const exists = prev.includes(genre)
                          if (exists) {
                            if (prev.length === 1) return prev
                            return prev.filter((g) => g !== genre)
                          }
                          return [...prev, genre]
                        })
                      }}
                      className={cn(
                        'shrink-0 cursor-pointer rounded-full px-3.5 py-1 text-xs font-medium transition-all duration-200',
                        isSelected
                          ? 'bg-amber-400 text-black shadow-sm shadow-amber-400/20 font-semibold'
                          : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700 hover:text-white',
                      )}
                    >
                      {genre}
                    </button>
                  )
                })}
              </div>
            )}
          </HomeMovieSection>
        </div>
      </main>
    </>
  )

  if (isTV) {
    return (
      <div className="relative h-screen w-full overflow-y-auto overflow-x-hidden text-white scrollbar-none transform-gpu">
        {content}
      </div>
    )
  }

  return (
    <ScrollArea className="relative h-screen w-full overflow-x-hidden text-white">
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

function HomeMovieSection({
  title,
  icon,
  movies,
  isLoading,
  viewMoreSearch,
  showRating = false,
  children,
}: HomeMovieSectionProps) {
  if (!isLoading && movies.length === 0 && !children) {
    return null
  }

  return (
    <section className="pt-2 min-w-0 overflow-x-visible *:px-8 lg:*:px-16">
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
            }}
            className="w-full max-w-screen"
          >
            <CarouselContent className="py-3 overflow-visible first:ml-8 last:mr-8">
              {movies.map((movie) => {
                // const isHovered = hoveredMovieId === movie.id

                return (
                  <CarouselItem
                    key={movie.id}
                    className={cn(
                      "basis-45 pl-8 sm:basis-55 md:basis-65 lg:basis-75",
                      "hover:scale-104 focus-within:scale-104",
                      'transition-transform duration-150 ease-out will-change-transform transform-gpu',
                    )}
                    onFocus={(e) => {
                      e.target.scrollIntoView({
                        'block' : 'center'
                      })
                    }}
                  >
                    <MovieItem movie={movie} showRating={showRating} />
                  </CarouselItem>
                )
              })}

              {/* View More Card as Final Carousel Item */}
              {viewMoreSearch && (
                <CarouselItem
                  key="view-more-card"
                  className="basis-45 pl-8 sm:basis-55 md:basis-65 lg:basis-75"
                >
                  <Link
                    to="/library"
                    search={viewMoreSearch}
                    className="group block h-full select-none outline-none! focus:outline-none"
                  >
                    <div
                      className={cn(
                        'relative aspect-2/3 w-full overflow-hidden rounded-2xl border-2 border-dashed border-zinc-800 bg-zinc-900/40 p-4',
                        'flex flex-col items-center justify-center text-center gap-3',
                        "group-focus:border-4 group-focus:border-white",
                      )}
                    >
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-400/10 text-amber-400 transition-transform duration-150 group-hover:scale-110 group-hover:bg-amber-400 group-hover:text-black">
                        <ChevronRight className="h-6 w-6" />
                      </div>
                      <div>
                        <span className="block text-sm font-semibold text-white group-hover:text-amber-400 transition-colors">
                          View More
                        </span>
                        <span className="mt-0.5 block text-xs text-zinc-400">
                          Explore All
                        </span>
                      </div>
                    </div>
                  </Link>
                </CarouselItem>
              )}
            </CarouselContent>
            {
              !isWebOS() &&
              <>
                <CarouselPrevious className="-left-6 hidden border-zinc-700 bg-zinc-900/90 text-white shadow-lg hover:bg-zinc-800 md:flex" />
                <CarouselNext className="-right-6 hidden border-zinc-700 bg-zinc-900/90 text-white shadow-lg hover:bg-zinc-800 md:flex" />
              </>
            }
          </Carousel>
        </div>
      )}
    </section>
  )
}
