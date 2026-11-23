import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, useEffect } from 'react'
import {
  Info,
  Play,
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
import { LinkButton } from '#components/linkbutton'
import { MovieItem } from '#components/mao/movie-item'
import { isWebOS } from '#lib/platform'

export const Route = createFileRoute('/')({
  component: Index,
})

function Index() {
  useDocumentTitle('Mao')
  const { setType: setHeaderType } = useHeaderContext()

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

  const [hoveredMovie, setHoveredMovie] = useState<MovieSummary | null>(null)

  const defaultHeroMovie = recentlyAdded[0] || recentlyReleased[0] || topRated[0] || null

  const [featuredMovie] = useDebouncedValue(hoveredMovie || defaultHeroMovie, {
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

  // Active movie for hero backdrop: either currently hovered card or first movie in library
  const backdropUrl = featuredMovie?.images?.backdrop_url || ''

  return (
    <ScrollArea className="relative h-screen w-full overflow-x-hidden text-white">
      {/* Dynamic Ambient Hero Backdrop */}
      {backdropUrl && (
        <div
          className="pointer-events-none fixed top-0 left-0 -z-2 h-screen w-full transition-all duration-700 ease-in-out"
          style={{
            backgroundImage: `url(${backdropUrl})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center 20%',
          }}
        />
      )}

      {/* Atmospheric Vignette Gradients */}
      <div className="pointer-events-none fixed top-0 left-0 -z-1 h-screen w-full bg-linear-to-r from-zinc-950 via-zinc-950/70 to-transparent" />
      <div className="pointer-events-none fixed top-0 left-0 -z-1 h-screen w-full bg-linear-to-t from-zinc-950 via-zinc-950/60 to-transparent" />

      <main className="relative z-10 flex flex-col gap-10 px-6 pt-24 pb-20 md:px-16 lg:px-24">
        {/* Hero Spotlight Section */}
        {!isInitialLoading && featuredMovie ? (
          <div className="mb-4 max-w-2xl min-h-[45vh] flex flex-col justify-end transition-all duration-500 ease-out">
            <AnimatePresence mode='popLayout'>
              {featuredMovie.images?.logo_url ? (
                <motion.img
                  key={featuredMovie.title}
                  src={featuredMovie.images.logo_url}
                  alt={featuredMovie.title}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="my-5 max-h-24 max-w-xs object-contain drop-shadow-xl md:max-h-28 md:max-w-md"
                />
              ) : (
                <motion.h1
                  key={featuredMovie.title}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="my-4 text-4xl font-extrabold tracking-tight drop-shadow-md md:text-5xl lg:text-6xl">
                  {featuredMovie.title}
                </motion.h1>
              )}
            </AnimatePresence>

            {/* <div className="flex items-center gap-3 text-sm text-zinc-300">
              {featuredMovie.release_date && (
                <span>{featuredMovie.release_date.split('-')[0]}</span>
              )}
            </div> */}

            <p className="mt-4 line-clamp-3 leading-relaxed text-zinc-300/90 text-sm md:text-base">
              {featuredMovie.overview}
            </p>

            <div className="mt-6 flex items-center gap-3">
              <LinkButton
                to="/library/title/$id/play"
                params={{ id: String(featuredMovie.id) }}
                size="lg" className="cursor-pointer font-medium">
                <Play className="mr-1.5 h-4 w-4 fill-current" />
                Play
              </LinkButton>
              <LinkButton
                to="/library/title/$id"
                params={{ id: String(featuredMovie.id) }}
                size="lg" variant="outline" className="cursor-pointer bg-zinc-900/50 backdrop-blur-xs">
                <Info className="mr-1.5 h-4 w-4" />
                More Info
              </LinkButton>
            </div>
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
            hoveredMovieId={hoveredMovie?.id}
            onHoverMovie={setHoveredMovie}
          />

          {/* Recently Released Section */}
          <HomeMovieSection
            title="Recently Released"
            icon={<Calendar className="h-5 w-5 text-amber-400" />}
            movies={recentlyReleased}
            isLoading={isRecentlyReleasedLoading}
            viewMoreSearch={{ sort: 'recently_released' }}
            hoveredMovieId={hoveredMovie?.id}
            onHoverMovie={setHoveredMovie}
          />

          {/* Top Rated Section */}
          <HomeMovieSection
            title="Top Rated"
            icon={<Sparkles className="h-5 w-5 text-amber-400" />}
            movies={topRated}
            isLoading={isTopRatedLoading}
            viewMoreSearch={{ sort: 'rating' }}
            hoveredMovieId={hoveredMovie?.id}
            showRating
            onHoverMovie={setHoveredMovie}
          />

          {/* Discover by Genre Section */}
          {/* Discover by Genre Section */}
          <HomeMovieSection
            title="Discover by Genre"
            icon={<Compass className="h-5 w-5 text-amber-400" />}
            movies={genreMovies}
            isLoading={isGenreMoviesLoading}
            viewMoreSearch={selectedGenres.length > 0 ? { genre: selectedGenres } : undefined}
            hoveredMovieId={hoveredMovie?.id}
            onHoverMovie={setHoveredMovie}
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
    </ScrollArea>
  )
}

interface HomeMovieSectionProps {
  title: string
  icon: React.ReactNode
  movies: MovieSummary[]
  isLoading?: boolean
  showRating ?: boolean
  viewMoreSearch?: {
    sort?: GetMoviesSortKey
    genre?: string[]
  }
  hoveredMovieId?: number | null
  onHoverMovie: (movie: MovieSummary) => void
  children?: React.ReactNode
}

function HomeMovieSection({
  title,
  icon,
  movies,
  isLoading,
  viewMoreSearch,
  // hoveredMovieId,
  onHoverMovie,
  showRating = false,
  children,
}: HomeMovieSectionProps) {
  if (!isLoading && movies.length === 0 && !children) {
    return null
  }

  return (
    <section className="pt-2 min-w-0 overflow-x-visible md:-mx-16 lg:-mx-24 *:px-8 lg:*:px-16">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 px-8 lg:px-16">
        {viewMoreSearch ? (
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
            <CarouselContent className="ml-8 lg:ml-16 py-3 ">
              {movies.map((movie) => {
                // const isHovered = hoveredMovieId === movie.id

                return (
                  <CarouselItem
                    key={movie.id}
                    className="basis-40 pl-4 sm:basis-44 md:basis-48 lg:basis-52"
                    onMouseEnter={() => onHoverMovie(movie)}
                  >
                    <MovieItem movie={movie} onHoverMovie={onHoverMovie} showRating={showRating} />
                  </CarouselItem>
                )
              })}

              {/* View More Card as Final Carousel Item */}
              {viewMoreSearch && (
                <CarouselItem
                  key="view-more-card"
                  className="basis-40 pl-4 sm:basis-44 md:basis-48 lg:basis-52"
                >
                  <Link
                    to="/library"
                    search={viewMoreSearch}
                    className="group block h-full select-none focus:outline-none"
                  >
                    <div
                      className={cn(
                        'relative aspect-2/3 w-full overflow-hidden rounded-2xl border-2 border-dashed border-zinc-800 bg-zinc-900/40 p-4',
                        'flex flex-col items-center justify-center text-center gap-3',
                        'transition-all duration-300 ease-out',
                        'group-hover:scale-105 group-hover:border-amber-400 group-hover:bg-zinc-800/80 group-hover:shadow-xl group-hover:shadow-amber-500/10',
                        'group-focus-visible:ring-2 group-focus-visible:ring-amber-400 group-focus-visible:border-amber-400',
                      )}
                    >
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-400/10 text-amber-400 transition-transform duration-300 group-hover:scale-110 group-hover:bg-amber-400 group-hover:text-black">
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
            <CarouselPrevious className="-left-6 hidden border-zinc-700 bg-zinc-900/90 text-white shadow-lg hover:bg-zinc-800 md:flex" />
            <CarouselNext className="-right-6 hidden border-zinc-700 bg-zinc-900/90 text-white shadow-lg hover:bg-zinc-800 md:flex" />
          </Carousel>
        </div>
      )}
    </section>
  )
}
