import { createFileRoute, Link } from '@tanstack/react-router'
import { useState, useEffect } from 'react'
import { Film, Info, Play, Plus, RefreshCw, Star } from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '#components/ui/carousel'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#components/ui/dialog'
import { useGetMovies } from '../api/generated/hooks/useGetMovies'
import { useSyncMovieById } from '../api/generated/hooks/useSyncMovieById'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useHeaderContext } from '../context/header'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { AnimatePresence, motion } from 'motion/react'
import { cn } from 'cn'
import type { MovieSummary } from '../api/generated/types/MovieSummary'

export const Route = createFileRoute('/')({
  component: Index,
})

function Index() {
  useDocumentTitle('Mao Media - Movies')
  const { setType: setHeaderType } = useHeaderContext()

  const { data: movies = [], isLoading, isError, error, refetch } = useGetMovies()
  const [hoveredMovie, setHoveredMovie] = useState<MovieSummary | null>(null)
  const [newMovieId, setNewMovieId] = useState('')
  const [syncDialogOpen, setSyncDialogOpen] = useState(false)

  const [featuredMovie] = useDebouncedValue(hoveredMovie || (movies.length > 0 ? movies[0] : null), {
    wait: 1000
  })

  const syncMutation = useSyncMovieById({
    mutation: {
      onSuccess: () => {
        refetch()
        setNewMovieId('')
        setSyncDialogOpen(false)
      },
    },
  })

  useEffect(() => {
    setHeaderType('floating')
    return () => {
      setHeaderType()
    }
  }, [setHeaderType])

  // Active movie for hero backdrop: either currently hovered card or first movie in library
  const backdropUrl = featuredMovie?.images?.backdrop_url || ''

  const handleSyncSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const id = parseInt(newMovieId.trim(), 10)
    if (!isNaN(id) && id > 0) {
      syncMutation.mutate({ path: { id } })
    }
  }

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden text-white">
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

      <main className="relative z-10 min-h-screen grid grid-rows-2 gap-6 px-6 pt-24 pb-16 md:px-16 lg:px-24">
        {/* Hero Spotlight Section */}
        {featuredMovie ? (
          <div className="mb-10 max-w-2xl transition-all duration-500 ease-out h-full flex flex-col justify-end">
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

            <div className="flex items-center gap-3 text-sm text-zinc-300">
              {featuredMovie.release_date && (
                <span>{featuredMovie.release_date.split('-')[0]}</span>
              )}
              {featuredMovie.vote_average !== undefined && (
                <>
                  <span>•</span>
                  <div className="flex items-center gap-1 font-semibold text-amber-400">
                    <Star className="h-3.5 w-3.5 fill-amber-400" />
                    <span>{featuredMovie.vote_average.toFixed(1)}</span>
                  </div>
                </>
              )}
            </div>

            <p className="mt-4 line-clamp-3 leading-relaxed text-zinc-300/90 text-sm md:text-base">
              {featuredMovie.overview}
            </p>

            <div className="mt-6 flex items-center gap-3">
              <Link
                to="/library/title/$id"
                params={{ id: String(featuredMovie.id) }}
              >
                <Button size="lg" className="cursor-pointer font-medium">
                  <Play className="mr-1.5 h-4 w-4 fill-current" />
                  View Movie
                </Button>
              </Link>
              <Link
                to="/library/title/$id"
                params={{ id: String(featuredMovie.id) }}
              >
                <Button size="lg" variant="outline" className="cursor-pointer bg-zinc-900/50 backdrop-blur-xs">
                  <Info className="mr-1.5 h-4 w-4" />
                  More Info
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          <div className="mb-10 max-w-xl">
            <h1 className="text-4xl font-bold md:text-5xl">Mao Media Library</h1>
            <p className="mt-3 text-zinc-400">
              High-performance local movie storage and media caching powered by SQLite and TMDB.
            </p>
          </div>
        )}

        {/* Poster Carousel Section */}
        <section className="pt-6 min-w-0">
          <div className="mb-5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Film className="h-5 w-5 text-amber-400" />
              <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
                Library
              </h2>
              {movies.length > 0 && (
                <span className="rounded-full bg-zinc-800/90 px-2.5 py-0.5 text-xs font-medium text-zinc-300">
                  {movies.length}
                </span>
              )}
            </div>

            {/* Sync New Movie Dialog */}
            <Dialog open={syncDialogOpen} onOpenChange={setSyncDialogOpen}>
              <DialogTrigger
                render={
                  <Button variant="outline" size="sm" className="cursor-pointer border-zinc-700 bg-zinc-900/80 backdrop-blur-xs hover:border-zinc-500">
                    <Plus className="mr-1.5 h-3.5 w-3.5 text-amber-400" />
                    Sync Movie
                  </Button>
                }
              />
              <DialogContent className="max-w-md bg-zinc-900 border-zinc-800 text-white">
                <DialogHeader>
                  <DialogTitle>Sync Movie from TMDB</DialogTitle>
                  <DialogDescription className="text-zinc-400">
                    Enter any TMDB Movie ID to fetch metadata and cache posters, backdrops, logos, and cast images locally.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSyncSubmit} className="mt-4 space-y-4">
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-zinc-300 uppercase tracking-wider">
                      TMDB Movie ID
                    </label>
                    <Input
                      type="number"
                      placeholder="e.g. 157336 (Interstellar), 680 (Pulp Fiction)"
                      value={newMovieId}
                      onChange={(e) => setNewMovieId(e.target.value)}
                      className="bg-zinc-950 border-zinc-800 text-white placeholder:text-zinc-600"
                      required
                    />
                  </div>
                  {syncMutation.error && (
                    <p className="text-xs text-rose-400">
                      {(syncMutation.error as any)?.data?.error || syncMutation.error.message}
                    </p>
                  )}
                  <div className="flex justify-end gap-2 pt-2">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setSyncDialogOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      disabled={syncMutation.isPending || !newMovieId.trim()}
                    >
                      {syncMutation.isPending ? (
                        <>
                          <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                          Syncing...
                        </>
                      ) : (
                        'Sync & Download'
                      )}
                    </Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>
          </div>

          {/* Error State */}
          {isError && (
            <div className="my-4 rounded-xl border border-rose-900/50 bg-rose-950/20 p-4 text-center text-sm text-rose-300">
              Failed to load movies from backend cache.{' '}
              {(error as any)?.data?.error || error?.message}
            </div>
          )}

          {/* Loading Skeleton */}
          {isLoading && (
            <div className="flex gap-4 overflow-hidden py-4">
              {[...Array(5)].map((_, i) => (
                <div
                  key={i}
                  className="aspect-2/3 w-40 shrink-0 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/60"
                />
              ))}
            </div>
          )}

          {/* Empty State */}
          {!isLoading && movies.length === 0 && (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 py-16 text-center">
              <Film className="h-12 w-12 text-zinc-600" />
              <h3 className="mt-4 text-lg font-semibold text-zinc-200">No movies cached yet</h3>
              <p className="mt-1 max-w-sm text-sm text-zinc-500">
                Sync movies using the button above or visit <code className="text-amber-400">/title/:id</code> to download posters and metadata.
              </p>
              <Button
                variant="outline"
                className="mt-5 cursor-pointer"
                onClick={() => setSyncDialogOpen(true)}
              >
                <Plus className="mr-2 h-4 w-4" />
                Sync First Movie
              </Button>
            </div>
          )}

          {/* Poster Carousel */}
          {!isLoading && movies.length > 0 && (
            <div className="relative w-full">
              <Carousel
                opts={{
                  align: 'start',
                  dragFree: true,
                }}
                className="w-full max-w-screen"
              >
                <CarouselContent className="ml-4 py-3">
                  {movies.map((movie) => {
                    const isHovered = hoveredMovie?.id === movie.id
                    const posterUrl = movie.images?.poster_url

                    return (
                      <CarouselItem
                        key={movie.id}
                        className="basis-40 pl-4 sm:basis-44 md:basis-48 lg:basis-52"
                        onMouseEnter={() => setHoveredMovie(movie)}
                      >
                        <Link
                          to="/library/title/$id"
                          params={{ id: String(movie.id) }}
                          className="group block select-none focus:outline-none"
                        >
                          {/* Poster Card Container */}
                          <div
                            className={cn(
                              'relative aspect-2/3 w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900 shadow-lg',
                              'transition-all duration-300 ease-out',
                              'group-hover:scale-105 group-hover:border-amber-400/80 group-hover:shadow-2xl group-hover:shadow-amber-500/10',
                              'group-focus-visible:ring-2 group-focus-visible:ring-amber-400',
                              isHovered && 'border-amber-400/60 ring-1 ring-amber-400/40',
                            )}
                          >
                            {posterUrl ? (
                              <img
                                src={posterUrl}
                                alt={movie.title}
                                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-103"
                                loading="lazy"
                              />
                            ) : (
                              <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center">
                                <Film className="h-10 w-10 text-zinc-600" />
                                <span className="mt-2 text-xs font-medium text-zinc-400">
                                  {movie.title}
                                </span>
                              </div>
                            )}

                            {/* Rating Badge */}
                            {movie.vote_average !== undefined && movie.vote_average > 0 && (
                              <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-amber-400 backdrop-blur-md shadow-xs">
                                <Star className="h-3 w-3 fill-amber-400" />
                                <span>{movie.vote_average.toFixed(1)}</span>
                              </div>
                            )}

                            {/* Subtle bottom gradient inside poster */}
                            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-black/80 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
                          </div>

                          {/* Movie Metadata Label below Poster */}
                          <div className="mt-3 px-1">
                            <h3 className="truncate text-sm font-semibold text-zinc-100 transition-colors group-hover:text-amber-400">
                              {movie.title}
                            </h3>
                            <div className="mt-0.5 flex items-center justify-between text-xs text-zinc-400">
                              <span>
                                {movie.release_date
                                  ? movie.release_date.split('-')[0]
                                  : 'N/A'}
                              </span>
                              
                            </div>
                          </div>
                        </Link>
                      </CarouselItem>
                    )
                  })}
                </CarouselContent>
                <CarouselPrevious className="-left-6 hidden border-zinc-700 bg-zinc-900/90 text-white shadow-lg hover:bg-zinc-800 md:flex" />
                <CarouselNext className="-right-6 hidden border-zinc-700 bg-zinc-900/90 text-white shadow-lg hover:bg-zinc-800 md:flex" />
              </Carousel>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
