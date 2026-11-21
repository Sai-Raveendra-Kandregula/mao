import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import {
  Folder,
  Plus,
  RefreshCw,
  Trash2,
  AlertCircle,
  Search,
  CheckCircle2,
  Film,
} from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useGetLibraries } from '../../api/generated/hooks/useGetLibraries'
import { useCreateLibrary } from '../../api/generated/hooks/useCreateLibrary'
import { useDeleteLibrary } from '../../api/generated/hooks/useDeleteLibrary'
import { useGetScanStatus } from '../../api/generated/hooks/useGetScanStatus'
import { useTriggerLibraryScan } from '../../api/generated/hooks/useTriggerLibraryScan'
import { useGetUnmatchedMedia } from '../../api/generated/hooks/useGetUnmatchedMedia'
import { useMatchMediaFile } from '../../api/generated/hooks/useMatchMediaFile'
import { useSearchTmdbMovies } from '../../api/generated/hooks/useSearchTmdbMovies'
import type { MediaFileItem } from '../../api/generated/types/MediaFileItem'
import type { TmdbSearchResult } from '../../api/generated/types/TmdbSearchResult'
import { cn } from 'cn'

export const Route = createFileRoute('/settings/')({
  component: ManagePage,
})

function formatBytes(bytes: number, decimals = 1) {
  if (bytes === 0) return '0 B'
  const k = 1024
  const dm = decimals < 0 ? 0 : decimals
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i]
}

function formatDuration(seconds?: number | null) {
  if (!seconds || seconds <= 0) return null
  const hrs = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  if (hrs > 0) {
    return `${hrs}h ${mins}m`
  }
  return `${mins}m`
}

function ManagePage() {
  useDocumentTitle('Mao - Library & Media Management')

  // Libraries
  const { data: libraries = [], refetch: refetchLibs } = useGetLibraries()
  const createLibraryMutation = useCreateLibrary({
    mutation: {
      onSuccess: () => {
        refetchLibs()
        setNewLibName('')
        setNewLibPath('')
      },
    },
  })
  const deleteLibraryMutation = useDeleteLibrary({
    mutation: {
      onSuccess: () => {
        refetchLibs()
      },
    },
  })

  // Scan Status & Trigger
  const { data: scanStatus, refetch: refetchScanStatus } = useGetScanStatus({
    query: {
      refetchInterval: (query) => (query.state.data?.is_scanning ? 1500 : 8000),
    },
  })
  const triggerScanMutation = useTriggerLibraryScan({
    mutation: {
      onSuccess: () => {
        refetchScanStatus()
      },
    },
  })

  // Unmatched Media
  const { data: unmatchedData, refetch: refetchUnmatched } = useGetUnmatchedMedia({
    query: { limit: 100 },
  })
  const unmatchedFiles = unmatchedData?.items || []
  const totalUnmatched = unmatchedData?.total || 0

  // Manual Matching Modal State
  const [matchingFile, setMatchingFile] = useState<MediaFileItem | null>(null)
  const [searchTitle, setSearchTitle] = useState('')
  const [searchYear, setSearchYear] = useState('')

  // New Library Form State
  const [newLibName, setNewLibName] = useState('')
  const [newLibPath, setNewLibPath] = useState('')

  const handleOpenMatchModal = (file: MediaFileItem) => {
    setMatchingFile(file)
    setSearchTitle(file.parsed_title || file.file_name)
    setSearchYear(file.parsed_year ? String(file.parsed_year) : '')
  }

  const handleCreateLibrary = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newLibPath.trim() || !newLibName.trim()) return
    createLibraryMutation.mutate({
      body: {
        name: newLibName.trim(),
        path: newLibPath.trim(),
      },
    })
  }

  const handleTriggerScan = () => {
    triggerScanMutation.mutate({ body: {} })
  }

  return (
    <div className="min-h-screen px-6 pt-6 pb-20 text-white md:px-16 lg:px-24">
      {/* Header & Status */}
      <div className="mb-10 flex flex-col justify-between gap-4 border-b border-zinc-800 pb-8 md:flex-row md:items-center">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white md:text-4xl">
            Library & Media Management
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Configure watched directories, monitor background scraping & MediaInfo extraction, and link unmatched files.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button
            size="lg"
            variant="outline"
            className="cursor-pointer border-zinc-700 bg-zinc-900/80 hover:border-zinc-500"
            disabled={scanStatus?.is_scanning || triggerScanMutation.isPending}
            onClick={handleTriggerScan}
          >
            <RefreshCw
              className={cn(
                'mr-2 h-4 w-4',
                (scanStatus?.is_scanning || triggerScanMutation.isPending) && 'animate-spin text-amber-400',
              )}
            />
            {scanStatus?.is_scanning ? 'Scanning Filesystem...' : 'Scan All Libraries'}
          </Button>
        </div>
      </div>

      {/* Active Scan Progress Banner */}
      {scanStatus?.is_scanning && (
        <div className="mb-8 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 shadow-lg backdrop-blur-md">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <RefreshCw className="h-5 w-5 animate-spin text-amber-400" />
              <div>
                <p className="font-semibold text-amber-200">
                  Scanning {scanStatus.current_library || 'Libraries'}...
                </p>
                <p className="text-xs text-amber-300/80">
                  Inspecting MediaInfo & matching strict Title + Year against TMDB
                </p>
              </div>
            </div>
            <div className="flex gap-4 font-mono text-xs text-zinc-300">
              <span>Found: {scanStatus.files_found}</span>
              <span>Scanned: {scanStatus.files_scanned}</span>
              <span className="text-emerald-400">Matched: {scanStatus.files_matched}</span>
              <span className="text-amber-400">Unmatched: {scanStatus.files_unmatched}</span>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-12 lg:grid-cols-3">
        {/* Left Column: Configured Libraries (1 col) */}
        <div className="space-y-6">
          <div className="flex items-center gap-2 text-xl font-bold text-zinc-100">
            <Folder className="h-5 w-5 text-amber-400" />
            <h2>Watched Libraries</h2>
          </div>

          {/* List of Libraries */}
          <div className="space-y-3">
            {libraries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 p-6 text-center text-sm text-zinc-500">
                No library paths configured yet. Add your movie directory below.
              </div>
            ) : (
              libraries.map((lib) => (
                <div
                  key={lib.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-semibold text-zinc-100">{lib.name}</h3>
                      <p className="mt-1 font-mono text-xs text-zinc-400 break-all">{lib.path}</p>
                    </div>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="cursor-pointer text-zinc-500 hover:text-rose-400"
                      onClick={() => deleteLibraryMutation.mutate({ path: { id: lib.id } })}
                      title="Remove library"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-zinc-500">
                    <span className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      Live Watcher Active
                    </span>
                    <span>
                      {lib.last_scanned_at
                        ? `Scanned ${new Date(lib.last_scanned_at).toLocaleTimeString()}`
                        : 'Never scanned'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Add Library Form */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-5 shadow-md">
            <h3 className="text-sm font-semibold text-zinc-200">Add Watched Directory</h3>
            <p className="mt-1 text-xs text-zinc-500">
              Provide an absolute path accessible inside the backend environment.
            </p>
            <form onSubmit={handleCreateLibrary} className="mt-4 space-y-3">
              <div>
                <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                  Library Name
                </label>
                <Input
                  type="text"
                  placeholder="e.g. Movies"
                  value={newLibName}
                  onChange={(e) => setNewLibName(e.target.value)}
                  className="mt-1 bg-zinc-950 border-zinc-800 text-sm text-white"
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                  Filesystem Directory Path
                </label>
                <Input
                  type="text"
                  placeholder="e.g. /DATA/Movies"
                  value={newLibPath}
                  onChange={(e) => setNewLibPath(e.target.value)}
                  className="mt-1 font-mono bg-zinc-950 border-zinc-800 text-sm text-white"
                  required
                />
              </div>
              {createLibraryMutation.error && (
                <p className="text-xs text-rose-400">
                  {(createLibraryMutation.error as any)?.data?.error ||
                    createLibraryMutation.error.message}
                </p>
              )}
              <Button
                type="submit"
                size="sm"
                className="w-full cursor-pointer mt-2"
                disabled={createLibraryMutation.isPending || !newLibPath.trim()}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Add & Watch Path
              </Button>
            </form>
          </div>
        </div>

        {/* Right Column: Unmatched Media Section (2 cols) */}
        <div className="space-y-6 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xl font-bold text-zinc-100">
              <AlertCircle className="h-5 w-5 text-amber-400" />
              <h2>Unmatched Media</h2>
              {totalUnmatched > 0 && (
                <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                  {totalUnmatched} awaiting link
                </span>
              )}
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="cursor-pointer text-xs text-zinc-400 hover:text-white"
              onClick={() => refetchUnmatched()}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>

          {unmatchedFiles.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-12 text-center">
              <CheckCircle2 className="h-12 w-12 text-emerald-400" />
              <h3 className="mt-4 text-base font-semibold text-zinc-200">All media files matched!</h3>
              <p className="mt-1 text-sm text-zinc-500">
                Every video file in your watched libraries has been matched to TMDB.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {unmatchedFiles.map((file) => (
                <div
                  key={file.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-4 transition-all duration-200 hover:border-zinc-700 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <Film className="h-4 w-4 shrink-0 text-zinc-400" />
                      <h4 className="truncate font-semibold text-zinc-100 text-sm">
                        {file.file_name}
                      </h4>
                    </div>
                    <p className="truncate font-mono text-xs text-zinc-500">{file.file_path}</p>

                    {/* MediaInfo Badges */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {file.resolution_label && (
                        <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                          {file.resolution_label}
                        </span>
                      )}
                      {(file.video_codec || []).map((vt) => (
                        <span key={vt.id} className="rounded-md border border-zinc-700 bg-zinc-800/90 px-2 py-0.5 text-[11px] font-mono text-zinc-300">
                          {vt.codec}
                        </span>
                      ))}
                      {file.hdr_format && file.hdr_format !== 'SDR' && (
                        <span className="rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 text-[11px] font-medium text-purple-300">
                          {file.hdr_format}
                        </span>
                      )}
                      {(file.audio_codec || []).map((at) => (
                        <span key={at.id} className="rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-300">
                          {at.track_name || at.codec} {at.channels ? `(${at.channels})` : ''}
                        </span>
                      ))}
                      <span className="rounded-md border border-zinc-700/60 bg-zinc-800/60 px-2 py-0.5 text-[11px] text-zinc-400">
                        {formatBytes(file.file_size)}
                      </span>
                      {file.duration_seconds ? (
                        <span className="rounded-md border border-zinc-700/60 bg-zinc-800/60 px-2 py-0.5 text-[11px] text-zinc-400">
                          {formatDuration(file.duration_seconds)}
                        </span>
                      ) : null}
                    </div>

                    {file.parsed_title && (
                      <p className="text-xs text-zinc-400 pt-0.5">
                        Guessed Title:{' '}
                        <span className="font-medium text-zinc-200">{file.parsed_title}</span>
                        {file.parsed_year ? ` (${file.parsed_year})` : ''}
                      </p>
                    )}
                  </div>

                  <div className="shrink-0">
                    <Button
                      size="sm"
                      className="w-full cursor-pointer sm:w-auto font-medium"
                      onClick={() => handleOpenMatchModal(file)}
                    >
                      <Search className="mr-1.5 h-3.5 w-3.5" />
                      Match Movie
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Manual Search & Match Dialog */}
      {matchingFile && (
        <MatchDialog
          file={matchingFile}
          initialTitle={searchTitle}
          initialYear={searchYear}
          onClose={() => setMatchingFile(null)}
          onMatched={() => {
            setMatchingFile(null)
            refetchUnmatched()
          }}
        />
      )}
    </div>
  )
}

function MatchDialog({
  file,
  initialTitle,
  initialYear,
  onClose,
  onMatched,
}: {
  file: MediaFileItem
  initialTitle: string
  initialYear: string
  onClose: () => void
  onMatched: () => void
}) {
  const [query, setQuery] = useState(initialTitle)
  const [yearStr, setYearStr] = useState(initialYear)

  const parsedYear = parseInt(yearStr, 10)
  const yearParam = !isNaN(parsedYear) && parsedYear > 0 ? parsedYear : undefined

  const { data: searchResults = [], isLoading, isFetching } = useSearchTmdbMovies({
    query: {
      query: query.trim(),
      year: yearParam,
    },
  })

  const matchMutation = useMatchMediaFile({
    mutation: {
      onSuccess: () => {
        onMatched()
      },
    },
  })

  const handleLinkMovie = (movie: TmdbSearchResult) => {
    matchMutation.mutate({
      path: { id: file.id },
      body: { movie_id: movie.id },
    })
  }

  return (
    <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl bg-zinc-900 border-zinc-800 text-white max-h-[85vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle className="text-xl font-bold">Link Media File to Movie</DialogTitle>
          <DialogDescription className="text-zinc-400">
            Search TMDB to associate <span className="font-mono text-zinc-200">{file.file_name}</span> with its metadata.
          </DialogDescription>
        </DialogHeader>

        {/* Search Inputs */}
        <div className="grid grid-cols-1 gap-3 py-3 sm:grid-cols-3 shrink-0">
          <div className="sm:col-span-2">
            <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
              Movie Title
            </label>
            <div className="relative mt-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search TMDB movie title..."
                className="pl-9 bg-zinc-950 border-zinc-800 text-white"
              />
            </div>
          </div>
          <div>
            <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
              Year (Optional)
            </label>
            <Input
              type="number"
              value={yearStr}
              onChange={(e) => setYearStr(e.target.value)}
              placeholder="e.g. 2017"
              className="mt-1 bg-zinc-950 border-zinc-800 text-white"
            />
          </div>
        </div>

        {matchMutation.isPending && (
          <div className="flex items-center gap-2 rounded-lg bg-amber-500/10 p-3 text-xs text-amber-300">
            <RefreshCw className="h-4 w-4 animate-spin" />
            <span>Syncing movie metadata, cast profiles, and media assets from TMDB...</span>
          </div>
        )}

        {/* Search Results List */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-1 min-h-60">
          {isLoading || isFetching ? (
            <div className="flex h-48 items-center justify-center text-sm text-zinc-400">
              <RefreshCw className="mr-2 h-4 w-4 animate-spin text-amber-400" />
              Searching TMDB...
            </div>
          ) : searchResults.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center text-zinc-500">
              <Film className="h-8 w-8 text-zinc-600 mb-2" />
              <p className="text-sm">No TMDB movies found for "{query}".</p>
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
                    Link Movie
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
