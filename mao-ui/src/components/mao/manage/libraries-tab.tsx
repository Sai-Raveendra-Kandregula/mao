import { useState } from 'react'
import { AlertCircle, CheckCircle2, Film, Folder, Plus, RefreshCw, Search, Trash2, Tv } from 'lucide-react'
import { Button } from '#components/ui/button'
import { ConfirmDialog } from '#components/mao/confirm-dialog'
import { MatchMediaDialog } from '#components/mao/manage/match-media-dialog'
import { Input } from '#components/ui/input'
import { useCreateLibrary } from '../../../api/generated/hooks/useCreateLibrary'
import { useDeleteLibrary } from '../../../api/generated/hooks/useDeleteLibrary'
import { useGetLibraries } from '../../../api/generated/hooks/useGetLibraries'
import { useGetUnmatchedMedia } from '../../../api/generated/hooks/useGetUnmatchedMedia'
import { useTriggerLibraryScan } from '../../../api/generated/hooks/useTriggerLibraryScan'
import { cn } from 'cn'
import type { MediaFileItem } from '../../../api/generated/types/MediaFileItem'
import type { ScanStatusResponse } from '../../../api/generated/types/ScanStatusResponse'
import { formatBytes } from '../../../utils/size'
import { formatDuration } from '../../../utils/time'

export interface LibrariesTabProps {
  scanStatus?: ScanStatusResponse
  onScanTriggered?: () => void
}

export function LibrariesTab({ scanStatus, onScanTriggered }: LibrariesTabProps) {
  const triggerScanMutation = useTriggerLibraryScan({
    mutation: {
      onSuccess: () => {
        onScanTriggered?.()
      },
    },
  })

  const handleTriggerScan = (force = false, libraryId?: number) => {
    triggerScanMutation.mutate({
      body: {
        ...(libraryId !== undefined ? { library_id: libraryId } : {}),
        ...(force ? { force: true } : {}),
      },
    })
  }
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

  const { data: unmatchedData, refetch: refetchUnmatched } = useGetUnmatchedMedia({
    query: { limit: 100 },
  })
  const unmatchedFiles = unmatchedData?.items || []
  const totalUnmatched = unmatchedData?.total || 0

  const [matchingFile, setMatchingFile] = useState<MediaFileItem | null>(null)
  const [matchingMediaType, setMatchingMediaType] = useState<'movie' | 'tv'>('movie')
  const [searchTitle, setSearchTitle] = useState('')
  const [searchYear, setSearchYear] = useState('')
  const [newLibName, setNewLibName] = useState('')
  const [newLibPath, setNewLibPath] = useState('')
  const [newLibType, setNewLibType] = useState<'movie' | 'tv'>('movie')
  const [pendingDeleteLib, setPendingDeleteLib] = useState<{ id: number; name: string } | null>(null)

  const handleOpenMatchModal = (file: MediaFileItem) => {
    const libType = libraries.find((l) => l.id === file.library_id)?.type === 'tv' ? 'tv' : 'movie'
    setMatchingFile(file)
    setMatchingMediaType(libType)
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
        ...(newLibType === 'tv' ? { type: 'tv' } : {}),
      },
    })
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-end gap-2.5">
        <Button
          size="sm"
          variant="outline"
          className="cursor-pointer border-zinc-700 bg-zinc-900/80 hover:border-zinc-500"
          disabled={scanStatus?.is_scanning || triggerScanMutation.isPending}
          onClick={() => handleTriggerScan(false)}
        >
          <RefreshCw
            className={cn(
              'mr-2 h-3.5 w-3.5',
              (scanStatus?.is_scanning || triggerScanMutation.isPending) && 'animate-spin text-amber-400',
            )}
          />
          {scanStatus?.is_scanning ? 'Scanning Filesystem...' : 'Scan All Libraries'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="cursor-pointer border-zinc-700 bg-zinc-900/80 hover:border-zinc-500"
          disabled={scanStatus?.is_scanning || triggerScanMutation.isPending}
          onClick={() => handleTriggerScan(true)}
          title="Re-extract local media metadata and chapters for all files"
        >
          <RefreshCw
            className={cn(
              'mr-2 h-3.5 w-3.5',
              (scanStatus?.is_scanning || triggerScanMutation.isPending) && 'animate-spin text-amber-400',
            )}
          />
          Force Rescan
        </Button>
      </div>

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
                  Inspecting MediaInfo &amp; matching strict Title + Year against TMDB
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
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-zinc-100 truncate">{lib.name}</h3>
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs font-medium text-zinc-300 uppercase shrink-0">
                          {lib.type === 'tv' ? 'TV' : 'Movie'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-400 break-all">{lib.path}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={scanStatus?.is_scanning || triggerScanMutation.isPending}
                        className="h-7 px-2 cursor-pointer text-xs text-zinc-300 hover:bg-white/10! hover:text-white"
                        onClick={() => handleTriggerScan(false, lib.id)}
                        title="Rescan library"
                      >
                        <RefreshCw className="mr-1 h-3 w-3" />
                        Rescan
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={scanStatus?.is_scanning || triggerScanMutation.isPending}
                        className="h-7 px-2 cursor-pointer text-xs text-amber-300 hover:bg-white/10! hover:text-amber-200"
                        onClick={() => handleTriggerScan(true, lib.id)}
                        title="Force rescan library"
                      >
                        Force
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={deleteLibraryMutation.isPending}
                        className="cursor-pointer text-zinc-400 hover:text-rose-400"
                        onClick={() => setPendingDeleteLib({ id: lib.id, name: lib.name })}
                        title="Remove library"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      Watched Folder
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

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-5 shadow-md">
            <h3 className="text-sm font-semibold text-zinc-200">Add Watched Directory</h3>
            <p className="mt-1 text-xs text-zinc-500">
              Provide an absolute path accessible inside the backend environment.
            </p>
            <form onSubmit={handleCreateLibrary} className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-medium text-zinc-400 uppercase tracking-wider">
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
                <label className="text-xs font-medium text-zinc-400 uppercase tracking-wider">
                  Media Type
                </label>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewLibType('movie')}
                    className={cn(
                      'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                      newLibType === 'movie'
                        ? 'border-white bg-white text-zinc-950'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700',
                    )}
                  >
                    Movie
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewLibType('tv')}
                    className={cn(
                      'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                      newLibType === 'tv'
                        ? 'border-white bg-white text-zinc-950'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700',
                    )}
                  >
                    TV Show
                  </button>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-zinc-400 uppercase tracking-wider">
                  Filesystem Path
                </label>
                <Input
                  type="text"
                  placeholder="/mnt/media/movies"
                  value={newLibPath}
                  onChange={(e) => setNewLibPath(e.target.value)}
                  className="mt-1 bg-zinc-950 border-zinc-800 text-xs text-white"
                  required
                />
              </div>
              <Button
                type="submit"
                className="w-full cursor-pointer bg-white text-zinc-900 hover:bg-zinc-200"
                disabled={createLibraryMutation.isPending}
              >
                <Plus className="mr-1.5 h-4 w-4" />
                Add Directory
              </Button>
            </form>
          </div>
        </div>

        {/* Right Column: Unmatched Media (2 cols) */}
        <div className="space-y-6 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xl font-bold text-zinc-100">
              <AlertCircle className="h-5 w-5 text-amber-400" />
              <h2>Unmatched Media Files</h2>
              {totalUnmatched > 0 && (
                <span className="ml-2 rounded-full bg-amber-400/10 px-2.5 py-0.5 text-xs font-semibold text-amber-400 border border-amber-400/20">
                  {totalUnmatched} pending
                </span>
              )}
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="cursor-pointer text-zinc-400 hover:bg-white/10! hover:text-white"
              onClick={() => refetchUnmatched()}
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>

          {unmatchedFiles.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-12 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-400 mb-3" />
              <h3 className="text-base font-semibold text-zinc-200">Everything Matched</h3>
              <p className="mt-1 max-w-sm text-xs text-zinc-400">
                All scanned video files have been linked to metadata on TMDB.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {unmatchedFiles.map((file) => {
                const isTVFile = libraries.find((l) => l.id === file.library_id)?.type === 'tv'
                return (
                <div
                  key={file.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 shadow-sm transition-colors hover:border-zinc-700 md:flex-row md:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {isTVFile ? (
                        <Tv className="h-4 w-4 text-zinc-400 shrink-0" />
                      ) : (
                        <Film className="h-4 w-4 text-zinc-400 shrink-0" />
                      )}
                      <span className="font-semibold text-zinc-100 truncate text-sm">
                        {file.parsed_title || file.file_name}
                      </span>
                      {file.parsed_year && (
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs tabular-nums text-zinc-400">
                          {file.parsed_year}
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-xs text-zinc-400 truncate" title={file.file_path}>
                      {file.file_path}
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs tabular-nums text-zinc-400">
                      <span className="rounded bg-zinc-800/80 px-2 py-0.5 border border-zinc-700/50">
                        {formatBytes(file.file_size)}
                      </span>
                      {file.duration_seconds && (
                        <span className="rounded bg-zinc-800/80 px-2 py-0.5 border border-zinc-700/50">
                          {formatDuration(file.duration_seconds)}
                        </span>
                      )}
                      {file.resolution_label && (
                        <span className="rounded bg-zinc-800/80 px-2 py-0.5 border border-zinc-700/50 text-amber-300">
                          {file.resolution_label}
                        </span>
                      )}
                      {file.hdr_format && (
                        <span className="rounded bg-zinc-800/80 px-2 py-0.5 border border-zinc-700/50 text-indigo-300">
                          {file.hdr_format}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0 self-start md:self-center">
                    <Button
                      size="sm"
                      className="cursor-pointer bg-white text-zinc-900 hover:bg-zinc-200"
                      onClick={() => handleOpenMatchModal(file)}
                    >
                      <Search className="mr-1.5 h-3.5 w-3.5" />
                      Match
                    </Button>
                  </div>
                </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {matchingFile && (
        <MatchMediaDialog
          file={matchingFile}
          initialTitle={searchTitle}
          initialYear={searchYear}
          initialMediaType={matchingMediaType}
          onClose={() => setMatchingFile(null)}
          onMatched={() => {
            setMatchingFile(null)
            refetchUnmatched()
            refetchLibs()
          }}
        />
      )}
      <ConfirmDialog
        open={pendingDeleteLib !== null}
        onOpenChange={(o) => !o && setPendingDeleteLib(null)}
        title="Remove Library"
        description={`Remove watched library "${pendingDeleteLib?.name}"? Files on disk will not be deleted.`}
        confirmLabel="Remove"
        isPending={deleteLibraryMutation.isPending}
        onConfirm={() => {
          if (!pendingDeleteLib) return
          deleteLibraryMutation.mutate(
            { path: { id: pendingDeleteLib.id } },
            { onSuccess: () => setPendingDeleteLib(null) }
          )
        }}
      />
    </>
  )
}
