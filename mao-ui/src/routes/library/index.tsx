import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState, useEffect, useMemo, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useGetMoviesInfinite } from '../../api/generated/hooks/useGetMoviesInfinite'
import { useGetGenres } from '../../api/generated/hooks/useGetGenres'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'
import type { GetMoviesSortKey } from '../../api/generated/types/GetMovies'
import { useHeaderContext } from '../../context/header'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { cn } from 'cn'
import { useFocusable } from '#lib/spatial-navigation'
import {
  Film,
  Star,
  Play,
  Info,
  RefreshCw,
  LayoutGrid,
  List,
  Search,
  X,
  PlusCircle,
  ArrowUpDown,
  Tag,
} from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { LinkButton } from '#components/linkbutton'

export type LibrarySearchParams = {
  sort?: GetMoviesSortKey
  genre?: string[]
  q?: string
  view?: 'grid' | 'list'
}

export const Route = createFileRoute('/library/')({
  validateSearch: (search: Record<string, unknown>): LibrarySearchParams => {
    const validSorts: GetMoviesSortKey[] = [
      'recently_added',
      'recently_released',
      'rating',
      'title_asc',
      'title_desc',
    ]
    const sort = typeof search.sort === 'string' && validSorts.includes(search.sort as GetMoviesSortKey)
      ? (search.sort as GetMoviesSortKey)
      : undefined

    let genre: string[] | undefined
    if (Array.isArray(search.genre)) {
      const filtered = search.genre.filter((g): g is string => typeof g === 'string' && g.trim() !== '')
      if (filtered.length > 0) genre = filtered
    } else if (typeof search.genre === 'string' && search.genre.trim() !== '') {
      const split = search.genre.split(',').map((g) => g.trim()).filter(Boolean)
      if (split.length > 0) genre = split
    }

    const q = typeof search.q === 'string' && search.q.trim() !== ''
      ? search.q.trim()
      : undefined

    const view = search.view === 'list' || search.view === 'grid'
      ? (search.view as 'grid' | 'list')
      : undefined

    return { sort, genre, q, view }
  },
  component: LibraryRoute,
})

const PAGE_SIZE = 50

function LibraryRoute() {
  useDocumentTitle('Library - Mao')
  const { setType: setHeaderType } = useHeaderContext()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  const activeSort = search.sort || 'recently_added'
  const activeGenres = useMemo(() => search.genre || [], [search.genre])
  const viewMode = search.view || 'grid'

  const parentRef = useRef<HTMLDivElement>(null)
  const [searchTerm, setSearchTerm] = useState(search.q || '')
  const [debouncedSearch] = useDebouncedValue(searchTerm, { wait: 350 })

  const updateSearch = (updater: (prev: LibrarySearchParams) => LibrarySearchParams) => {
    navigate({
      search: (prev) => updater(prev as LibrarySearchParams),
      replace: true,
    })
  }

  // Sync debounced search to URL search param
  useEffect(() => {
    const trimmed = debouncedSearch.trim()
    if (trimmed !== (search.q || '')) {
      updateSearch((prev) => ({ ...prev, q: trimmed || undefined }))
    }
  }, [debouncedSearch])

  // Sync external URL q changes into local search input
  useEffect(() => {
    if (search.q !== undefined && search.q !== searchTerm) {
      setSearchTerm(search.q)
    }
  }, [search.q])

  const [containerWidth, setContainerWidth] = useState<number>(() => {
    return typeof window !== 'undefined' ? window.innerWidth : 1200
  })

  useEffect(() => {
    setHeaderType('floating')
    return () => {
      setHeaderType()
    }
  }, [setHeaderType])

  // Track container width for responsive column calculation
  useEffect(() => {
    const el = parentRef.current
    if (!el) return

    const updateWidth = () => {
      if (parentRef.current) {
        setContainerWidth(parentRef.current.clientWidth)
      }
    }
    updateWidth()

    const ro = new ResizeObserver(updateWidth)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Fetch available genres from backend
  const { data: availableGenres = [] } = useGetGenres()

  // Infinite query for movies using generated Kubb hook with TanStack Query
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isError,
    error,
    refetch,
  } = useGetMoviesInfinite({
    query: {
      query: debouncedSearch.trim() || undefined,
      genre: activeGenres.length > 0 ? activeGenres : undefined,
      sort: activeSort,
      limit: PAGE_SIZE,
    },
  })

  // Flatten all paginated pages into a single flat array
  const allMovies = useMemo<MovieSummary[]>(() => {
    return data?.pages.flatMap((page) => page) ?? []
  }, [data])

  // Calculate dynamic column count based on available width
  const columns = useMemo(() => {
    if (viewMode === 'list') return 1
    // Padding and margin considerations (px-6 md:px-12)
    const contentWidth = Math.max(300, containerWidth - 64)
    if (contentWidth < 680) return 2
    if (contentWidth < 960) return 3
    if (contentWidth < 1280) return 4
    if (contentWidth < 1600) return 5
    return 6
  }, [containerWidth, viewMode])

  // Group movies into rows based on column count
  const rows = useMemo<MovieSummary[][]>(() => {
    if (viewMode === 'list') {
      return allMovies.map((m) => [m])
    }
    const result: MovieSummary[][] = []
    for (let i = 0; i < allMovies.length; i += columns) {
      result.push(allMovies.slice(i, i + columns))
    }
    return result
  }, [allMovies, columns, viewMode])

  // Virtualizer setup
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (viewMode === 'list' ? 120 : 360),
    overscan: 4,
  })

  // Scroll back to top on search query, genre, or sort change
  useEffect(() => {
    rowVirtualizer.scrollToOffset(0)
  }, [debouncedSearch, activeGenres, activeSort])

  // Infinite scroll trigger: when the user scrolls near the bottom of virtualized list
  const virtualItems = rowVirtualizer.getVirtualItems()
  useEffect(() => {
    const lastItem = virtualItems[virtualItems.length - 1]
    if (!lastItem) return

    if (
      lastItem.index >= rows.length - 1 &&
      hasNextPage &&
      !isFetchingNextPage
    ) {
      fetchNextPage()
    }
  }, [virtualItems, rows.length, hasNextPage, isFetchingNextPage, fetchNextPage])

  return (
    <div
      ref={parentRef}
      className="relative h-screen w-full overflow-y-auto overflow-x-hidden text-white scroll-smooth"
    >
      {/* Ambient background glow */}
      <div className="pointer-events-none fixed inset-0 -z-1 bg-linear-to-b from-violet-950/20 via-zinc-950 to-zinc-950" />

      <main className="min-h-screen px-6 pt-24 pb-16 md:px-12 lg:px-16">
        {/* Library Header & Controls */}
        <div className="mb-8 flex flex-col gap-4 border-b border-zinc-800/80 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/10 text-amber-400 ring-1 ring-amber-400/20">
              <Film className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-2xl font-bold tracking-tight text-white md:text-3xl">
                  Library
                </h1>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Search filter input */}
            <div className="relative min-w-44 flex-1 sm:w-56 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <Input
                type="text"
                placeholder="Filter titles..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-9 w-full rounded-lg border-zinc-800 bg-zinc-900/80 pl-9 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400/60 focus:ring-1 focus:ring-amber-400/50"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('')
                    updateSearch((prev) => ({ ...prev, q: undefined }))
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Sort Dropdown Selector */}
            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-xs">
              <ArrowUpDown className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              <span className="text-zinc-400 hidden lg:inline">Sort:</span>
              <select
                value={activeSort}
                onChange={(e) => updateSearch((prev) => ({ ...prev, sort: e.target.value as GetMoviesSortKey }))}
                className="bg-transparent font-medium text-zinc-200 outline-none cursor-pointer hover:text-white"
              >
                <option value="recently_added" className="bg-zinc-900 text-white">Recently Added</option>
                <option value="recently_released" className="bg-zinc-900 text-white">Recently Released</option>
                <option value="rating" className="bg-zinc-900 text-white">Top Rated</option>
                <option value="title_asc" className="bg-zinc-900 text-white">Title (A–Z)</option>
                <option value="title_desc" className="bg-zinc-900 text-white">Title (Z–A)</option>
              </select>
            </div>

            {/* View Mode Switcher */}
            <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900/80 p-0.5">
              <Button
                variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => updateSearch((prev) => ({ ...prev, view: 'grid' }))}
                className={cn(
                  'h-8 px-2.5 text-xs',
                  viewMode === 'grid' && 'bg-zinc-800 text-white shadow-xs'
                )}
                title="Grid view"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="ml-1.5 hidden sm:inline">Grid</span>
              </Button>
              <Button
                variant={viewMode === 'list' ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => updateSearch((prev) => ({ ...prev, view: 'list' }))}
                className={cn(
                  'h-8 px-2.5 text-xs',
                  viewMode === 'list' && 'bg-zinc-800 text-white shadow-xs'
                )}
                title="List view"
              >
                <List className="h-3.5 w-3.5" />
                <span className="ml-1.5 hidden sm:inline">List</span>
              </Button>
            </div>
          </div>
        </div>

        {/* Genre Filter Pills */}
        {availableGenres.length > 0 && (
          <div className="mb-6 flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
            <button
              type="button"
              onClick={() => updateSearch((prev) => ({ ...prev, genre: undefined }))}
              className={cn(
                'shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-all cursor-pointer',
                activeGenres.length === 0
                  ? 'bg-amber-400 text-zinc-950 font-semibold shadow-xs'
                  : 'bg-zinc-900/80 text-zinc-400 border border-zinc-800 hover:text-white hover:border-zinc-700'
              )}
            >
              All Genres
            </button>
            {availableGenres.map((g) => {
              const isSelected = activeGenres.some((ag) => ag.toLowerCase() === g.toLowerCase())
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    updateSearch((prev) => {
                      const current = prev.genre || []
                      const exists = current.some((ag) => ag.toLowerCase() === g.toLowerCase())
                      const next = exists
                        ? current.filter((ag) => ag.toLowerCase() !== g.toLowerCase())
                        : [...current, g]
                      return {
                        ...prev,
                        genre: next.length > 0 ? next : undefined,
                      }
                    })
                  }}
                  className={cn(
                    'shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-all cursor-pointer',
                    isSelected
                      ? 'bg-amber-400 text-zinc-950 font-semibold shadow-xs'
                      : 'bg-zinc-900/80 text-zinc-400 border border-zinc-800 hover:text-white hover:border-zinc-700'
                  )}
                >
                  {g}
                </button>
              )
            })}
          </div>
        )}

        {/* Active Filter Indicators */}
        {(activeGenres.length > 0 || debouncedSearch || activeSort !== 'recently_added') && (
          <div className="mb-6 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span>Active filters:</span>
            {activeGenres.map((g) => (
              <span key={g} className="inline-flex items-center gap-1 rounded-md bg-amber-400/10 border border-amber-400/20 px-2 py-0.5 text-amber-300">
                <Tag className="h-3 w-3" />
                {g}
                <button
                  type="button"
                  onClick={() => {
                    updateSearch((prev) => {
                      const current = prev.genre || []
                      const next = current.filter((item) => item.toLowerCase() !== g.toLowerCase())
                      return {
                        ...prev,
                        genre: next.length > 0 ? next : undefined,
                      }
                    })
                  }}
                  className="hover:text-white ml-0.5 cursor-pointer font-bold"
                  title={`Remove ${g} filter`}
                >
                  ×
                </button>
              </span>
            ))}
            {activeSort !== 'recently_added' && (
              <span className="inline-flex items-center gap-1 rounded-md bg-zinc-800 border border-zinc-700/60 px-2 py-0.5 text-zinc-300">
                Sort: {activeSort.replace('_', ' ')}
              </span>
            )}
            {debouncedSearch && (
              <span className="inline-flex items-center gap-1 rounded-md bg-zinc-800 border border-zinc-700/60 px-2 py-0.5 text-zinc-300">
                Search: &ldquo;{debouncedSearch}&rdquo;
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setSearchTerm('')
                updateSearch(() => ({}))
              }}
              className="text-amber-400 hover:underline font-medium ml-2 cursor-pointer"
            >
              Reset all
            </button>
          </div>
        )}

        {/* Error State */}
        {isError && (
          <div className="my-8 rounded-2xl border border-rose-900/50 bg-rose-950/20 p-6 text-center text-sm text-rose-300">
            <p className="font-semibold">Failed to load library titles</p>
            <p className="mt-1 text-xs text-rose-400">
              {(error as any)?.data?.error || error?.message || 'Unknown network error'}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              className="mt-4 border-rose-800 bg-rose-900/30 text-rose-200 hover:bg-rose-900/50"
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Try Again
            </Button>
          </div>
        )}

        {/* Initial Loading Skeleton */}
        {isLoading && (
          <div
            className={cn(
              'grid gap-5',
              viewMode === 'grid'
                ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
                : 'grid-cols-1'
            )}
          >
            {[...Array(12)].map((_, i) => (
              <div
                key={i}
                className={cn(
                  'animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50',
                  viewMode === 'grid' ? 'aspect-2/3 w-full' : 'h-24 w-full'
                )}
              />
            ))}
          </div>
        )}

        {/* Empty State */}
        {!isLoading && allMovies.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/60 text-zinc-500">
              <Film className="h-8 w-8" />
            </div>
            {debouncedSearch ? (
              <>
                <h2 className="mt-4 text-xl font-bold text-white">
                  No matches for &ldquo;{debouncedSearch}&rdquo;
                </h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Try adjusting your search terms.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSearchTerm('')}
                  className="mt-4"
                >
                  Clear search
                </Button>
              </>
            ) : activeGenres.length > 0 ? (
              <>
                <h2 className="mt-4 text-xl font-bold text-white">
                  No titles found for &ldquo;{activeGenres.join(', ')}&rdquo;
                </h2>
                <p className="mt-1 text-sm text-zinc-400">
                  Try selecting another genre or viewing all titles.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => updateSearch((prev) => ({ ...prev, genre: undefined }))}
                  className="mt-4"
                >
                  Clear genre filters
                </Button>
              </>
            ) : (
              <>
                <h2 className="mt-4 text-xl font-bold text-white">
                  Your Library is Empty
                </h2>
                <p className="mt-1 max-w-sm text-sm text-zinc-400">
                  Add local library media folders in the management console to start scanning titles.
                </p>
                <LinkButton
                  to="/settings"
                  size="sm"
                  className="mt-5 inline-flex items-center gap-1.5"
                >
                  <PlusCircle className="h-4 w-4" />
                  Manage Libraries
                </LinkButton>
              </>
            )}
          </div>
        )}

        {/* Virtualized Movie Grid / List */}
        {!isLoading && rows.length > 0 && (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const rowMovies = rows[virtualRow.index]
              if (!rowMovies) return null

              return (
                <div
                  key={virtualRow.key}
                  data-index={virtualRow.index}
                  ref={rowVirtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                    ...(viewMode === 'grid'
                      ? {
                          display: 'grid',
                          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                          gap: '1.25rem',
                        }
                      : {
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.75rem',
                        }),
                  }}
                  className="pb-5"
                >
                  {rowMovies.map((movie) =>
                    viewMode === 'grid' ? (
                      <MovieGridCard key={movie.id} movie={movie} />
                    ) : (
                      <MovieListRow key={movie.id} movie={movie} />
                    )
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* Infinite Loading Indicator */}
        {isFetchingNextPage && (
          <div className="flex items-center justify-center gap-2.5 py-8 text-zinc-400">
            <RefreshCw className="h-4 w-4 animate-spin text-amber-400" />
            <span className="text-xs font-medium tracking-wide">
              Loading more titles...
            </span>
          </div>
        )}

        {/* End of List Notice */}
        {!hasNextPage && allMovies.length > 0 && !isLoading && (
          <div className="border-t border-zinc-900 py-8 text-center text-xs text-zinc-500">
            End of library • {allMovies.length} {allMovies.length === 1 ? 'title' : 'titles'} total
          </div>
        )}
      </main>
    </div>
  )
}

function MovieGridCard({ movie }: { movie: MovieSummary }) {
  const navigate = useNavigate()
  const { ref, focused } = useFocusable({
    onEnterPress: () => {
      navigate({ to: '/library/title/$id', params: { id: String(movie.id) } })
    },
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

  const posterUrl = movie.images?.poster_thumb_url || movie.images?.poster_url

  return (
    <Link
      ref={ref}
      to="/library/title/$id"
      params={{ id: String(movie.id) }}
      className="group block select-none focus:outline-none"
    >
      <div
        className={cn(
          'relative aspect-2/3 w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900 shadow-sm',
          focused && 'border-4 border-white',
          'group-focus:border-4 group-focus:border-white',
          'group-hover:border-4 group-hover:border-white',
        )}
      >
        {posterUrl ? (
          <img
            src={posterUrl}
            alt={movie.title}
            decoding="async"
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center">
            <Film className="h-10 w-10 text-zinc-600" />
            <span className="mt-2 line-clamp-2 text-xs font-medium text-zinc-400">
              {movie.title}
            </span>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-black/80 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
      </div>

      <div className="mt-2 px-0.5">
        <h3 className="truncate text-sm font-semibold text-zinc-100 transition-colors group-hover:text-amber-400">
          {movie.title}
        </h3>
        <div className="mt-0.5 flex items-center justify-between text-xs text-zinc-400">
          <span>
            {movie.release_date ? movie.release_date.split('-')[0] : 'N/A'}
          </span>
        </div>
      </div>
    </Link>
  )
}

function MovieListRow({ movie }: { movie: MovieSummary }) {
  const navigate = useNavigate()
  const { ref, focused } = useFocusable({
    onEnterPress: () => {
      navigate({ to: '/library/title/$id', params: { id: String(movie.id) } })
    },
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

  const posterUrl = movie.images?.poster_thumb_url || movie.images?.poster_url

  return (
    <div
      ref={ref}
      className={cn(
        'group flex items-center justify-between gap-4 rounded-xl border p-3 transition-all',
        focused
          ? 'border-4 border-white bg-zinc-900 ring-2 ring-white'
          : 'border-zinc-800/80 bg-zinc-900/60 hover:border-white/60 hover:bg-zinc-900/90'
      )}
    >
      <Link
        to="/library/title/$id"
        params={{ id: String(movie.id) }}
        className="flex min-w-0 flex-1 items-center gap-4 select-none focus:outline-none"
      >
        <div className="relative aspect-2/3 h-20 shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
          {posterUrl ? (
            <img
              src={posterUrl}
              alt={movie.title}
              decoding="async"
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-zinc-900">
              <Film className="h-6 w-6 text-zinc-600" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-sm font-semibold text-zinc-100 transition-colors group-hover:text-amber-400 md:text-base">
              {movie.title}
            </h3>
            {movie.vote_average !== undefined && movie.vote_average > 0 && (
              <span className="flex shrink-0 items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-xs font-semibold text-amber-400">
                <Star className="h-3 w-3 fill-amber-400" />
                {movie.vote_average.toFixed(1)}
              </span>
            )}
          </div>

          {movie.overview && (
            <p className="mt-1 line-clamp-1 text-xs leading-relaxed text-zinc-400/90 md:line-clamp-2">
              {movie.overview}
            </p>
          )}
        </div>
      </Link>

      <div className="flex shrink-0 items-center gap-2">
        <LinkButton
          to="/library/title/$id/play"
          params={{ id: String(movie.id) }}
          size="sm"
          className="cursor-pointer"
        >
          <Play className="mr-1 h-3.5 w-3.5 fill-current" />
          Play
        </LinkButton>
        <LinkButton
          to="/library/title/$id"
          params={{ id: String(movie.id) }}
          size="sm"
          variant="outline"
          className="cursor-pointer bg-zinc-900/60"
        >
          <Info className="h-3.5 w-3.5" />
        </LinkButton>
      </div>
    </div>
  )
}
