import { useState } from 'react'
import { Film, RefreshCw, Search } from 'lucide-react'
import { Button } from '#components/ui/button'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#components/ui/dialog'
import { Input } from '#components/ui/input'
import { useMatchMediaFile } from '../../../api/generated/hooks/useMatchMediaFile'
import { useSearchTmdbMovies } from '../../../api/generated/hooks/useSearchTmdbMovies'
import type { MediaFileItem } from '../../../api/generated/types/MediaFileItem'
import type { TmdbSearchResult } from '../../../api/generated/types/TmdbSearchResult'

export interface MatchMediaDialogProps {
  file: MediaFileItem
  initialTitle: string
  initialYear: string
  dialogTitle?: string
  actionLabel?: string
  onClose: () => void
  onMatched: (movieId: number) => void
}

export function MatchMediaDialog({
  file,
  initialTitle,
  initialYear,
  dialogTitle = 'Match Video File with TMDB',
  actionLabel = 'Link Movie',
  onClose,
  onMatched,
}: MatchMediaDialogProps) {
  const [query, setQuery] = useState(initialTitle)
  const [year, setYear] = useState(initialYear)
  const [searchTerm, setSearchTerm] = useState(initialTitle)
  const [searchYearTerm, setSearchYearTerm] = useState(initialYear ? Number(initialYear) : undefined)

  const { data: searchResults = [], isLoading, isFetching } = useSearchTmdbMovies({
    query: {
      query: searchTerm,
      year: searchYearTerm,
    },
  })

  const matchMutation = useMatchMediaFile({
    mutation: {
      onSuccess: (_data, variables) => {
        onMatched(variables.body.movie_id)
      },
    },
  })

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (!query.trim()) return
    setSearchTerm(query.trim())
    setSearchYearTerm(year.trim() ? Number(year.trim()) : undefined)
  }

  const handleLinkMovie = (movie: TmdbSearchResult) => {
    matchMutation.mutate({
      path: { id: file.id },
      body: {
        movie_id: movie.id,
      },
    })
  }

  return (
    <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-6 rounded-2xl border-zinc-800 bg-zinc-900/95 text-white shadow-2xl backdrop-blur-xl">
        <DialogHeader className="gap-1 border-b border-zinc-800/80 pb-4">
          <DialogTitle className="text-xl font-bold flex items-center gap-2">
            <Search className="h-5 w-5 text-amber-400" />
            {dialogTitle}
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-400 font-mono truncate" title={file.file_name}>
            {file.file_name}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSearch} className="my-4 flex gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
            <Input
              type="text"
              placeholder="Search movie title..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-9 bg-zinc-950 border-zinc-800 text-sm text-white"
            />
          </div>
          <div className="w-24">
            <Input
              type="number"
              placeholder="Year"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="bg-zinc-950 border-zinc-800 text-sm text-white font-mono"
            />
          </div>
          <Button
            type="submit"
            className="cursor-pointer bg-white text-zinc-900 hover:bg-zinc-200"
            disabled={isLoading || isFetching}
          >
            Search
          </Button>
        </form>

        <MaoScrollArea className="flex-1 min-h-60" contentClassName="space-y-3 pr-1">
          {isLoading || isFetching ? (
            <div className="flex h-48 items-center justify-center text-sm text-zinc-400">
              <RefreshCw className="mr-2 h-4 w-4 animate-spin text-amber-400" />
              Searching TMDB...
            </div>
          ) : searchResults.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center text-zinc-500">
              <Film className="h-8 w-8 text-zinc-600 mb-2" />
              <p className="text-sm">No TMDB movies found for &quot;{query}&quot;.</p>
              <p className="text-xs text-zinc-600 mt-1">Try refining the search title or clearing the year.</p>
            </div>
          ) : (
            searchResults.map((movie) => (
              <div
                key={movie.id}
                className="flex items-start gap-4 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 transition-colors hover:border-zinc-700"
              >
                <div className="relative aspect-2/3 w-16 shrink-0 overflow-hidden rounded-lg bg-zinc-800">
                  {movie.poster_url ? (
                    <img
                      src={movie.poster_url}
                      alt={movie.title}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                      <Film className="h-5 w-5" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="font-semibold text-zinc-100 text-base">{movie.title}</h4>
                    {movie.release_date && (
                      <span className="text-xs text-zinc-400 shrink-0 font-mono">
                        {movie.release_date.split('-')[0]}
                      </span>
                    )}
                  </div>

                  {movie.original_title && movie.original_title !== movie.title && (
                    <p className="text-xs italic text-zinc-500">{movie.original_title}</p>
                  )}

                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-400">
                    {movie.overview || 'No overview available.'}
                  </p>
                </div>

                <div className="shrink-0 self-center">
                  <Button
                    size="sm"
                    className="cursor-pointer font-medium"
                    disabled={matchMutation.isPending}
                    onClick={() => handleLinkMovie(movie)}
                  >
                    {actionLabel}
                  </Button>
                </div>
              </div>
            ))
          )}
        </MaoScrollArea>
      </DialogContent>
    </Dialog>
  )
}
