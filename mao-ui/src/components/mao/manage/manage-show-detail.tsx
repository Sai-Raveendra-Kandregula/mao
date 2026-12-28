import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ExternalLink, RefreshCw, Trash2, Tv } from 'lucide-react'
import { Button } from '#components/ui/button'
import { ConfirmDialog } from '#components/mao/confirm-dialog'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { getCachedImageUrl } from '#lib/image-cache'
import { formatBytes } from '../../../utils/size'
import { getShowByIdQueryKey, useGetShowById } from '../../../api/generated/hooks/useGetShowById'
import { getShowSeasonQueryKey, useGetShowSeason } from '../../../api/generated/hooks/useGetShowSeason'
import { getShowsQueryKey } from '../../../api/generated/hooks/useGetShows'
import { getHomeQueryKey } from '../../../api/generated/hooks/useGetHome'
import { useSyncShowById } from '../../../api/generated/hooks/useSyncShowById'
import { useDeleteShowById } from '../../../api/generated/hooks/useDeleteShowById'

export function ManageShowDetail({
    showId,
    onBack,
}: {
    showId: number
    onBack: () => void
}) {
    const queryClient = useQueryClient()
    const [selectedSeason, setSelectedSeason] = useState<number | null>(null)
    const [deleteOpen, setDeleteOpen] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)

    const {
        data: show,
        isLoading,
        isError,
        error,
        refetch,
    } = useGetShowById(
        { path: { id: showId } },
        { query: { enabled: showId > 0 } }
    )

    const activeSeasonNumber =
        selectedSeason ??
        show?.seasons?.[0]?.season_number ??
        null

    const {
        data: seasonDetails,
        isLoading: seasonLoading,
        isError: seasonError,
    } = useGetShowSeason(
        { path: { id: showId, seasonNumber: activeSeasonNumber ?? 1 } },
        { query: { enabled: showId > 0 && activeSeasonNumber !== null } }
    )

    const syncMutation = useSyncShowById({
        mutation: {
            onSuccess: () => {
                setActionError(null)
                void queryClient.invalidateQueries({ queryKey: getShowByIdQueryKey({ path: { id: showId } }) })
                if (activeSeasonNumber !== null) {
                    void queryClient.invalidateQueries({
                        queryKey: getShowSeasonQueryKey({ path: { id: showId, seasonNumber: activeSeasonNumber } }),
                    })
                }
                void queryClient.invalidateQueries({ queryKey: getShowsQueryKey() })
                void queryClient.invalidateQueries({ queryKey: getHomeQueryKey() })
            },
            onError: (err: any) => {
                setActionError(err?.data?.error || err?.message || 'Failed to sync show from TMDB')
            },
        },
    })

    const deleteMutation = useDeleteShowById({
        mutation: {
            onSuccess: () => {
                setDeleteOpen(false)
                void queryClient.invalidateQueries({ queryKey: getShowsQueryKey() })
                void queryClient.invalidateQueries({ queryKey: getHomeQueryKey() })
                onBack()
            },
            onError: (err: any) => {
                setDeleteOpen(false)
                setActionError(err?.data?.error || err?.message || 'Failed to delete show')
            },
        },
    })

    if (isLoading) {
        return (
            <div className="flex h-full items-center justify-center text-sm text-zinc-400">
                <RefreshCw className="mr-2 h-4 w-4 animate-spin text-amber-400" />
                Loading show details...
            </div>
        )
    }

    if (isError || !show) {
        return (
            <div className="mx-auto my-12 max-w-lg rounded-2xl border border-rose-900/50 bg-rose-950/20 p-6 text-center text-sm text-rose-300">
                <p className="font-semibold">Failed to load show</p>
                <p className="mt-1 text-xs text-rose-400">
                    {(error as any)?.data?.error || (error as Error)?.message || 'Show not found'}
                </p>
                <div className="mt-4 flex justify-center gap-2">
                    <Button variant="outline" size="sm" onClick={onBack}>
                        <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                        Back to Library
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>
                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                        Try Again
                    </Button>
                </div>
            </div>
        )
    }

    const posterUrl = getCachedImageUrl(show.images?.poster_thumb_url || show.images?.poster_url)
    const year = show.first_air_date ? new Date(show.first_air_date).getFullYear() : null

    return (
        <MaoScrollArea className="h-full" contentClassName="pb-12 pr-2">
            <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <Button variant="ghost" size="sm" onClick={onBack} className="cursor-pointer">
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        Back to Library
                    </Button>

                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={syncMutation.isPending}
                            onClick={() => syncMutation.mutate({ path: { id: show.id } })}
                            className="cursor-pointer"
                        >
                            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
                            {syncMutation.isPending ? 'Syncing...' : 'Sync from TMDB'}
                        </Button>
                        <Link to="/show-{$show_id}" params={{ show_id: `${show.id}` }}>
                            <Button variant="outline" size="sm" className="cursor-pointer">
                                <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                                Open Show
                            </Button>
                        </Link>
                        <Button
                            variant="destructive"
                            size="sm"
                            disabled={deleteMutation.isPending}
                            onClick={() => setDeleteOpen(true)}
                            className="cursor-pointer"
                        >
                            <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                            Delete
                        </Button>
                    </div>
                </div>

                {actionError && (
                    <div className="rounded-xl border border-rose-900/50 bg-rose-950/30 px-4 py-3 text-xs text-rose-300">
                        {actionError}
                    </div>
                )}

                <div className="flex flex-col gap-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-6 sm:flex-row">
                    <div className="aspect-2/3 w-36 shrink-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 sm:w-44">
                        {posterUrl ? (
                            <img src={posterUrl} alt={show.name} className="h-full w-full object-cover" />
                        ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-600">
                                <Tv className="h-10 w-10" />
                            </div>
                        )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-3">
                        <div>
                            <div className="mb-1 inline-flex items-center gap-1 rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-xs font-semibold text-amber-300">
                                <Tv className="h-3 w-3" />
                                TV Show
                            </div>
                            <h2 className="text-2xl font-bold text-white">{show.name}</h2>
                            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-zinc-400 tabular-nums">
                                {year && Number.isFinite(year) && <span>{year}</span>}
                                {show.status && <span>{show.status}</span>}
                                {show.number_of_seasons !== undefined && <span>{show.number_of_seasons} seasons</span>}
                                {show.number_of_episodes !== undefined && <span>{show.number_of_episodes} episodes</span>}
                                {show.vote_average !== undefined && show.vote_average > 0 && (
                                    <span>★ {show.vote_average.toFixed(1)}</span>
                                )}
                            </div>
                        </div>

                        {show.genres.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                                {show.genres.map((g) => (
                                    <span
                                        key={g}
                                        className="rounded-md border border-zinc-800 bg-zinc-950/60 px-2 py-0.5 text-xs text-zinc-300"
                                    >
                                        {g}
                                    </span>
                                ))}
                            </div>
                        )}

                        {show.overview && (
                            <p className="max-w-3xl text-sm leading-relaxed text-zinc-300">
                                {show.overview}
                            </p>
                        )}
                    </div>
                </div>

                {/* Seasons & Episodes */}
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                        {show.seasons.map((season) => {
                            const active = activeSeasonNumber === season.season_number
                            return (
                                <Button
                                    key={season.id}
                                    variant={active ? 'secondary' : 'ghost'}
                                    size="sm"
                                    onClick={() => setSelectedSeason(season.season_number)}
                                    className="cursor-pointer tabular-nums"
                                >
                                    {season.name || `Season ${season.season_number}`}
                                    <span className="ml-1.5 text-xs text-zinc-400">({season.episode_count})</span>
                                </Button>
                            )
                        })}
                    </div>

                    {seasonLoading ? (
                        <div className="py-8 text-center text-xs text-zinc-400">Loading episodes...</div>
                    ) : seasonError ? (
                        <div className="rounded-xl border border-rose-900/50 bg-rose-950/20 p-4 text-xs text-rose-300">
                            Failed to load episodes for this season.
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {(seasonDetails?.episodes ?? []).map((ep) => (
                                <div
                                    key={ep.id}
                                    className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-4 py-3"
                                >
                                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                                        <p className="text-sm font-medium text-white tabular-nums">
                                            E{ep.episode_number} · {ep.name}
                                        </p>
                                        {ep.air_date && (
                                            <span className="text-xs text-zinc-400 tabular-nums">{ep.air_date}</span>
                                        )}
                                    </div>
                                    {ep.media_files && ep.media_files.length > 0 ? (
                                        <div className="mt-2 space-y-1">
                                            {ep.media_files.map((mf) => (
                                                <div
                                                    key={mf.id}
                                                    className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400"
                                                >
                                                    <span className="truncate">{mf.file_path}</span>
                                                    <span className="shrink-0 tabular-nums">{formatBytes(mf.file_size)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="mt-1 text-xs text-zinc-500">No media file linked</p>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            <ConfirmDialog
                open={deleteOpen}
                onOpenChange={setDeleteOpen}
                title={`Delete "${show.name}"?`}
                description="This removes the show record from Mao's library database. Media files on disk are not deleted."
                confirmLabel="Delete Show"
                isPending={deleteMutation.isPending}
                onConfirm={() => deleteMutation.mutate({ path: { id: show.id } })}
            />
        </MaoScrollArea>
    )
}
