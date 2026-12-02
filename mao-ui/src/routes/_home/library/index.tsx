import { createFileRoute } from '@tanstack/react-router'
import { useState, useEffect, useMemo, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useGetMoviesInfinite } from '../../../api/generated/hooks/useGetMoviesInfinite'
import { useGetGenres } from '../../../api/generated/hooks/useGetGenres'
import type { MovieSummary } from '../../../api/generated/types/MovieSummary'
import type { GetMoviesSortKey } from '../../../api/generated/types/GetMovies'
import { useHeaderContext } from '../../../context/header'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { cn } from 'cn'
import {
  Film,
  RefreshCw,
  Search,
  X,
  PlusCircle,
  ArrowUpDown,
  Tag,
} from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { LinkButton } from '#components/linkbutton'
import { MovieItem } from '#components/mao/movie-item'

export type LibrarySearchParams = {
  sort?: GetMoviesSortKey
  genre?: string[]
  q?: string
  view?: 'grid' | 'list'
}

export const Route = createFileRoute('/_home/library/')({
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

    return { sort, genre, q }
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
    // Padding and margin considerations (px-6 md:px-12)
    const contentWidth = Math.max(300, containerWidth - 64)
    if (contentWidth < 680) return 2
    if (contentWidth < 960) return 3
    if (contentWidth < 1280) return 4
    if (contentWidth < 1600) return 5
    return 6
  }, [containerWidth])

  // Group movies into rows based on column count
  const rows = useMemo<MovieSummary[][]>(() => {
    const result: MovieSummary[][] = []
    for (let i = 0; i < allMovies.length; i += columns) {
      result.push(allMovies.slice(i, i + columns))
    }
    return result
  }, [allMovies, columns])

  // Virtualizer setup
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (360),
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
      className="relative h-screen w-full overflow-y-auto overflow-x-hidden text-white scroll-auto"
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
              'grid gap-8',
              'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
            )}
          >
            {[...Array(12)].map((_, i) => (
              <div
                key={i}
                className={cn(
                  'animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50',
                  'aspect-2/3 w-full'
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

                    display: 'grid',
                    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                    gap: '2.5rem',
                  }}
                  className="pb-5"
                >
                  {rowMovies.map((movie) =>
                    <MovieItem key={movie.id} movie={movie} from='library' />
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