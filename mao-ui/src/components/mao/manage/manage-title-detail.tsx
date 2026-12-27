import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import {
    ArrowLeft,
    Check,
    Clock,
    ExternalLink,
    Film,
    HardDrive,
    Layers,
    Link2,
    Pencil,
    RefreshCw,
    Sparkles,
    Subtitles,
    Trash2,
    Unlink,
    Volume2,
    X,
} from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { ConfirmDialog } from '#components/mao/confirm-dialog'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { MatchMediaDialog } from '#components/mao/manage/match-media-dialog'
import { getCachedImageUrl } from '#lib/image-cache'
import { formatTime } from '#lib/player-formatting'
import { getMovieByIdQueryKey, useGetMovieById } from '../../../api/generated/hooks/useGetMovieById'
import { getMoviesInfiniteQueryKey } from '../../../api/generated/hooks/useGetMoviesInfinite'
import { getHomeQueryKey } from '../../../api/generated/hooks/useGetHome'
import { getUnmatchedMediaQueryKey } from '../../../api/generated/hooks/useGetUnmatchedMedia'
import { useUnmatchMediaFile } from '../../../api/generated/hooks/useUnmatchMediaFile'
import { useSyncMovieById } from '../../../api/generated/hooks/useSyncMovieById'
import {
    getMediaFileCreditsQueryKey,
    useGetMediaFileCredits,
} from '../../../api/generated/hooks/useGetMediaFileCredits'
import { useRedetectMediaFileCredits } from '../../../api/generated/hooks/useRedetectMediaFileCredits'
import { useUpdateMediaFileCredits } from '../../../api/generated/hooks/useUpdateMediaFileCredits'
import { useUpdateMediaFileLabel } from '../../../api/generated/hooks/useUpdateMediaFileLabel'
import type { MediaFileItem } from '../../../api/generated/types/MediaFileItem'
import { formatBytes } from '../../../utils/size'

function parseTimestampInput(raw: string): number | null {
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
        const val = Number(trimmed)
        return Number.isFinite(val) && val >= 0 ? val : null
    }
    const parts = trimmed.split(':').map((p) => Number(p))
    if (parts.some((p) => !Number.isFinite(p) || p < 0)) return null
    if (parts.length === 2) {
        return parts[0] * 60 + parts[1]
    }
    if (parts.length === 3) {
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    }
    return null
}

function MediaFileMetadataCard({
    mf,
    onRelink,
    onUnlinked,
}: {
    mf: MediaFileItem
    onRelink: (mf: MediaFileItem) => void
    onUnlinked: () => void
}) {
    const queryClient = useQueryClient()
    const { data: credits } = useGetMediaFileCredits(
        { path: { id: mf.id } },
        {
            query: {
                enabled: mf.id > 0,
                refetchInterval: (q) => (q.state.data?.status === 'pending' ? 5000 : false),
            },
        }
    )

    const [editingSegmentType, setEditingSegmentType] = useState<'intro' | 'credits' | null>(null)
    const [startInput, setStartInput] = useState('')
    const [endInput, setEndInput] = useState('')
    const [creditsError, setCreditsError] = useState<string | null>(null)

    const introSeg = credits?.segments?.find((s) => s.type === 'intro')
    const creditsSeg = credits?.segments?.find((s) => s.type === 'credits')
    const resolvedCreditsStart = creditsSeg?.start_seconds ?? credits?.credits_start_seconds
    const resolvedCreditsEnd = creditsSeg?.end_seconds ?? credits?.credits_end_seconds
    const [editingLabel, setEditingLabel] = useState(false)
    const [labelInput, setLabelInput] = useState(mf.label ?? '')
    const [confirmUnlinkOpen, setConfirmUnlinkOpen] = useState(false)

    const updateLabelMutation = useUpdateMediaFileLabel({
        mutation: {
            onSuccess: () => {
                setEditingLabel(false)
                if (mf.movie_id) {
                    queryClient.invalidateQueries({ queryKey: getMovieByIdQueryKey({ path: { id: mf.movie_id } }) })
                }
            },
        },
    })

    const unmatchMutation = useUnmatchMediaFile({
        mutation: {
            onSuccess: () => {
                onUnlinked()
            },
        },
    })

    const invalidateCredits = () => {
        queryClient.invalidateQueries({ queryKey: getMediaFileCreditsQueryKey({ path: { id: mf.id } }) })
        if (mf.movie_id) {
            queryClient.invalidateQueries({ queryKey: getMovieByIdQueryKey({ path: { id: mf.movie_id } }) })
        }
    }

    const redetectMutation = useRedetectMediaFileCredits({
        mutation: {
            onSuccess: () => {
                setCreditsError(null)
                setEditingSegmentType(null)
                invalidateCredits()
            },
            onError: (err: any) => {
                setCreditsError(err?.data?.error || err?.message || 'Failed to re-detect credits')
            },
        },
    })

    const updateCreditsMutation = useUpdateMediaFileCredits({
        mutation: {
            onSuccess: () => {
                setCreditsError(null)
                setEditingSegmentType(null)
                invalidateCredits()
            },
            onError: (err: any) => {
                setCreditsError(err?.data?.error || err?.message || 'Failed to update credits')
            },
        },
    })

    const openEditSegment = (type: 'intro' | 'credits') => {
        setCreditsError(null)
        if (type === 'intro') {
            setStartInput(introSeg?.start_seconds != null ? formatTime(introSeg.start_seconds) : '')
            setEndInput(introSeg?.end_seconds != null ? formatTime(introSeg.end_seconds) : '')
        } else {
            setStartInput(resolvedCreditsStart != null ? formatTime(resolvedCreditsStart) : '')
            setEndInput(resolvedCreditsEnd != null ? formatTime(resolvedCreditsEnd) : '')
        }
        setEditingSegmentType(type)
    }

    const handleSaveCredits = () => {
        const segType = editingSegmentType ?? 'credits'
        let startSec: number | null = null
        if (startInput.trim() !== '') {
            startSec = parseTimestampInput(startInput)
            if (startSec === null) {
                setCreditsError('Enter a valid start time (e.g. 0:00:30 or seconds)')
                return
            }
        }
        let endSec: number | null = null
        if (endInput.trim() !== '') {
            endSec = parseTimestampInput(endInput)
            if (endSec === null || endSec <= 0 || (startSec !== null && endSec <= startSec)) {
                setCreditsError('End time must be greater than start time')
                return
            }
        }
        if (startSec === null && endSec === null) {
            setCreditsError('Enter a start time, end time, or both')
            return
        }
        updateCreditsMutation.mutate({
            path: { id: mf.id },
            body: {
                segment_type: segType,
                credits_start_seconds: startSec,
                credits_end_seconds: endSec,
            },
        })
    }

    const handleClearCredits = () => {
        const segType = editingSegmentType ?? 'credits'
        updateCreditsMutation.mutate({
            path: { id: mf.id },
            body: {
                segment_type: segType,
                credits_start_seconds: null,
                credits_end_seconds: null,
            },
        })
    }

    const audioTracks = mf.audio_tracks ?? mf.audio_codec ?? []
    const subtitleTracks = mf.subtitle_tracks ?? mf.subtitles ?? []
    const chapters = mf.chapters ?? []
    const primaryVideoCodec = mf.video_tracks?.[0]?.codec ?? mf.video_codec?.[0]?.codec
    const primaryAudioCodec = audioTracks[0]?.codec

    return (
        <div className="space-y-4 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                        <HardDrive className="size-4 shrink-0 text-amber-400" />
                        <span className="truncate">{mf.file_name}</span>
                    </div>
                    <p className="break-all text-xs text-zinc-400">{mf.file_path}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                        {editingLabel ? (
                            <>
                                <Input
                                    value={labelInput}
                                    onChange={(e) => setLabelInput(e.target.value)}
                                    placeholder="e.g. Theatrical Cut, IMAX, Extended"
                                    className="h-7 w-64 text-xs"
                                />
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={updateLabelMutation.isPending}
                                    onClick={() =>
                                        updateLabelMutation.mutate({
                                            path: { id: mf.id },
                                            body: { label: labelInput.trim() || null },
                                        })
                                    }
                                    className="h-7 gap-1 px-2.5 text-xs"
                                >
                                    <Check className="size-3" />
                                    Save
                                </Button>
                                {mf.label && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={updateLabelMutation.isPending}
                                        onClick={() =>
                                            updateLabelMutation.mutate({
                                                path: { id: mf.id },
                                                body: { label: null },
                                            })
                                        }
                                        className="h-7 gap-1 px-2.5 text-xs text-red-300 hover:text-red-200"
                                    >
                                        <Trash2 className="size-3" />
                                        Clear
                                    </Button>
                                )}
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                        setEditingLabel(false)
                                        setLabelInput(mf.label ?? '')
                                    }}
                                    className="h-7 px-2 text-xs hover:bg-white/10! hover:text-white"
                                >
                                    Cancel
                                </Button>
                            </>
                        ) : (
                            <>
                                <span className="text-xs text-zinc-400">
                                    Version Label:{' '}
                                    <span className={mf.label ? 'font-medium text-emerald-300' : 'text-zinc-500'}>
                                        {mf.label || 'Not set (uses filename)'}
                                    </span>
                                </span>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                        setLabelInput(mf.label ?? '')
                                        setEditingLabel(true)
                                    }}
                                    className="h-6 gap-1 px-2 text-xs text-zinc-300 hover:text-white"
                                >
                                    <Pencil className="size-3" />
                                    {mf.label ? 'Edit Label' : 'Set Label'}
                                </Button>
                            </>
                        )}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    {mf.resolution_label && (
                        <span className="rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-medium text-zinc-200">
                            {mf.resolution_label}
                        </span>
                    )}
                    {mf.hdr_format && (
                        <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-300">
                            {mf.hdr_format}
                        </span>
                    )}
                    {mf.extension && (
                        <span className="rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5 uppercase text-zinc-300">
                            {mf.extension.replace(/^\./, '')}
                        </span>
                    )}
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onRelink(mf)}
                        className="h-7 gap-1.5 px-2.5 text-xs"
                    >
                        <Link2 className="size-3" />
                        Relink TMDB
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={unmatchMutation.isPending}
                        onClick={() => setConfirmUnlinkOpen(true)}
                        className="h-7 gap-1.5 px-2.5 text-xs text-red-300 hover:text-red-200"
                    >
                        <Unlink className="size-3" />
                        {unmatchMutation.isPending ? 'Unlinking…' : 'Unlink'}
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3">
                    <div className="text-zinc-500">Size</div>
                    <div className="mt-1 font-medium text-zinc-200">{formatBytes(mf.file_size)}</div>
                </div>
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3">
                    <div className="text-zinc-500">Duration</div>
                    <div className="mt-1 font-medium text-zinc-200">
                        {mf.duration_seconds ? formatTime(mf.duration_seconds) : 'Unknown'}
                    </div>
                </div>
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3">
                    <div className="text-zinc-500">Video Codec</div>
                    <div className="mt-1 font-medium text-zinc-200">{primaryVideoCodec || 'Unknown'}</div>
                </div>
                <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3">
                    <div className="text-zinc-500">Audio</div>
                    <div className="mt-1 font-medium text-zinc-200">
                        {primaryAudioCodec || 'Unknown'} {mf.audio_channels ? `(${mf.audio_channels})` : ''}
                    </div>
                </div>
            </div>

            {/* Credits Timestamps */}
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                        <Sparkles className="size-3.5 text-amber-400" />
                        <span>Credits Timestamps</span>
                        {credits?.source && (
                            <span className="rounded bg-zinc-800 px-2 py-0.5 text-[11px] font-normal text-zinc-300">
                                source: {credits.source}
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-1.5">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={redetectMutation.isPending || updateCreditsMutation.isPending}
                            onClick={() => redetectMutation.mutate({ path: { id: mf.id } })}
                            className="h-7 gap-1.5 px-2.5 text-xs"
                        >
                            <RefreshCw className={redetectMutation.isPending ? 'size-3 animate-spin' : 'size-3'} />
                            Re-detect
                        </Button>
                        {!editingSegmentType && (
                            <>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openEditSegment('intro')}
                                    className="h-7 gap-1.5 px-2.5 text-xs"
                                >
                                    <Pencil className="size-3" />
                                    Edit Intro
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => openEditSegment('credits')}
                                    className="h-7 gap-1.5 px-2.5 text-xs"
                                >
                                    <Pencil className="size-3" />
                                    Edit Credits
                                </Button>
                            </>
                        )}
                    </div>
                </div>

                {editingSegmentType ? (
                    <div className="mt-3 space-y-2.5">
                        <p className="text-xs font-medium text-zinc-300">
                            Editing {editingSegmentType === 'intro' ? 'Intro' : 'Credits'} Timestamps
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                            <div className="space-y-1">
                                <label className="text-xs text-zinc-400">
                                    Start {editingSegmentType === 'intro' ? '(optional, blank = start)' : '(HH:MM:SS or sec)'}
                                </label>
                                <Input
                                    value={startInput}
                                    onChange={(e) => setStartInput(e.target.value)}
                                    placeholder={editingSegmentType === 'intro' ? 'blank or e.g. 0:00:30' : 'e.g. 2:38:05'}
                                    className="h-8 text-xs tabular-nums"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs text-zinc-400">
                                    End (optional{editingSegmentType === 'credits' ? ', blank = end' : ''})
                                </label>
                                <Input
                                    value={endInput}
                                    onChange={(e) => setEndInput(e.target.value)}
                                    placeholder={editingSegmentType === 'intro' ? 'e.g. 0:01:30' : 'e.g. 2:44:00'}
                                    className="h-8 text-xs tabular-nums"
                                />
                            </div>
                        </div>
                        {creditsError && <p className="text-xs text-red-400">{creditsError}</p>}
                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                type="button"
                                size="sm"
                                disabled={updateCreditsMutation.isPending}
                                onClick={handleSaveCredits}
                                className="h-7 gap-1 px-2.5 text-xs"
                            >
                                <Check className="size-3" />
                                Save
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={updateCreditsMutation.isPending}
                                onClick={handleClearCredits}
                                className="h-7 gap-1 px-2.5 text-xs text-red-300 hover:text-red-200"
                            >
                                <Trash2 className="size-3" />
                                Clear
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    setEditingSegmentType(null)
                                    setCreditsError(null)
                                }}
                                className="h-7 gap-1 px-2.5 text-xs"
                            >
                                <X className="size-3" />
                                Cancel
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="mt-2 space-y-1 text-xs text-zinc-400">
                        <div>
                            <span className="text-zinc-300">Intro: </span>
                            {introSeg ? (
                                <span className="text-emerald-300">
                                    {introSeg.start_seconds != null ? formatTime(introSeg.start_seconds) : 'Start'}
                                    {introSeg.end_seconds != null ? ` → ${formatTime(introSeg.end_seconds)}` : ' → End'}
                                </span>
                            ) : (
                                <span>Not detected</span>
                            )}
                        </div>
                        <div>
                            <span className="text-zinc-300">Credits: </span>
                            {resolvedCreditsStart != null ? (
                                <span className="text-emerald-300">
                                    {formatTime(resolvedCreditsStart)}
                                    {resolvedCreditsEnd != null ? ` → ${formatTime(resolvedCreditsEnd)}` : ''}
                                </span>
                            ) : credits?.status === 'pending' ? (
                                <span className="text-amber-300">Scanning tail for credits…</span>
                            ) : (
                                <span>Not detected</span>
                            )}
                        </div>
                        {creditsError && <p className="mt-1 text-xs text-red-400">{creditsError}</p>}
                    </div>
                )}
            </div>

            {/* Tracks & Chapters Summary */}
            <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/50 p-3.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                        <Volume2 className="size-3.5 text-zinc-400" />
                        <span>Audio Tracks ({audioTracks.length})</span>
                    </div>
                    {audioTracks.length === 0 ? (
                        <p className="text-xs text-zinc-500">None</p>
                    ) : (
                        <ul className="space-y-1 text-xs text-zinc-400">
                            {audioTracks.map((t) => (
                                <li key={t.id} className="truncate">
                                    {t.language || 'und'} · {t.codec || 'unknown'} {t.channels ? `(${t.channels})` : ''}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/50 p-3.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                        <Subtitles className="size-3.5 text-zinc-400" />
                        <span>Subtitles ({subtitleTracks.length})</span>
                    </div>
                    {subtitleTracks.length === 0 ? (
                        <p className="text-xs text-zinc-500">None</p>
                    ) : (
                        <ul className="space-y-1 text-xs text-zinc-400">
                            {subtitleTracks.map((t) => (
                                <li key={t.id} className="truncate">
                                    {t.language || 'und'} · {t.codec || 'text'}
                                    {t.is_forced ? ' (Forced)' : ''}
                                    {t.is_sdh ? ' (SDH)' : ''}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/50 p-3.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                        <Clock className="size-3.5 text-zinc-400" />
                        <span>Chapters ({chapters.length})</span>
                    </div>
                    {chapters.length === 0 ? (
                        <p className="text-xs text-zinc-400">None</p>
                    ) : (
                        <MaoScrollArea className="max-h-32" contentClassName="pr-2">
                            <ul className="space-y-1 text-xs text-zinc-400">
                                {chapters.map((ch) => (
                                    <li key={ch.index} className="flex justify-between gap-2">
                                        <span className="truncate">{ch.title || `Chapter ${ch.index + 1}`}</span>
                                        <span className="shrink-0 tabular-nums text-zinc-400">
                                            {formatTime(ch.start_seconds)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </MaoScrollArea>
                    )}
                </div>
            </div>
            <ConfirmDialog
                open={confirmUnlinkOpen}
                onOpenChange={setConfirmUnlinkOpen}
                title="Unlink Media File"
                description={`Unlink "${mf.file_name}" from this TMDB title? It will return to the unmatched media queue.`}
                confirmLabel="Unlink"
                isPending={unmatchMutation.isPending}
                onConfirm={() => {
                    unmatchMutation.mutate(
                        { path: { id: mf.id } },
                        { onSuccess: () => setConfirmUnlinkOpen(false) }
                    )
                }}
            />
        </div>
    )
}

export function ManageTitleDetail({
    titleId,
    onBack,
}: {
    titleId: number
    onBack: () => void
}) {
    const queryClient = useQueryClient()
    const [relinkingFile, setRelinkingFile] = useState<MediaFileItem | null>(null)
    const { data: movie, isLoading, isError } = useGetMovieById({ path: { id: titleId } })
    const syncMutation = useSyncMovieById({
        mutation: {
            onSuccess: () => {
                queryClient.invalidateQueries({ queryKey: getMovieByIdQueryKey({ path: { id: titleId } }) })
            },
        },
    })

    const posterSrc = getCachedImageUrl(movie?.images?.poster_thumb_url || movie?.images?.poster_url)
    const mediaFiles = movie?.media_files ?? []

    return (
        <MaoScrollArea className="min-h-0 h-full" contentClassName="pr-2">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <Button variant="outline" size="sm" onClick={onBack} className="gap-2">
                    <ArrowLeft className="size-4" />
                    Back to Library
                </Button>

                {movie && (
                    <div className="flex flex-wrap items-center gap-2.5">
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={syncMutation.isPending}
                            onClick={() => syncMutation.mutate({ path: { id: movie.id } })}
                            className="gap-2"
                        >
                            <RefreshCw className={syncMutation.isPending ? 'size-4 animate-spin' : 'size-4'} />
                            {syncMutation.isPending ? 'Syncing TMDB…' : 'Re-sync TMDB'}
                        </Button>

                        <Link
                            to="/title-{$id}"
                            params={{ id: String(movie.id) }}
                            className="inline-flex h-8 items-center gap-2 rounded-md bg-white px-3 text-xs font-semibold text-black transition-colors hover:bg-white/90"
                        >
                            <span>Open Title Page</span>
                            <ExternalLink className="size-3.5" />
                        </Link>
                    </div>
                )}
            </div>

            {isLoading ? (
                <div className="py-16 text-center text-sm text-zinc-400">Loading title metadata…</div>
            ) : isError || !movie ? (
                <div className="py-16 text-center text-sm text-red-400">Failed to load title #{titleId}.</div>
            ) : (
                <div className="space-y-6 pb-8">
                    <div className="flex flex-col gap-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-5 sm:flex-row">
                        <div className="aspect-2/3 w-36 shrink-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                            {posterSrc ? (
                                <img src={posterSrc} alt={movie.title} className="h-full w-full object-cover" />
                            ) : (
                                <div className="flex h-full w-full items-center justify-center text-zinc-600">
                                    <Film className="size-8" />
                                </div>
                            )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-3">
                            <div>
                                <h2 className="text-2xl font-bold text-white">{movie.title}</h2>
                                {movie.original_title && movie.original_title !== movie.title && (
                                    <p className="text-xs text-zinc-400">Original title: {movie.original_title}</p>
                                )}
                                {movie.tagline && <p className="mt-1 text-sm italic text-zinc-400">{movie.tagline}</p>}
                            </div>

                            <div className="flex flex-wrap gap-2 text-xs text-zinc-300">
                                <span className="rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5">
                                    TMDB #{movie.id}
                                </span>
                                {movie.release_date && (
                                    <span className="rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5">
                                        {movie.release_date}
                                    </span>
                                )}
                                {movie.runtime ? (
                                    <span className="rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5">
                                        {movie.runtime} min
                                    </span>
                                ) : null}
                                {movie.certification && (
                                    <span className="rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5">
                                        {movie.certification}
                                    </span>
                                )}
                                {movie.vote_average ? (
                                    <span className="rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5">
                                        ★ {movie.vote_average.toFixed(1)}
                                    </span>
                                ) : null}
                            </div>

                            {movie.overview && (
                                <p className="text-sm leading-relaxed text-zinc-300">{movie.overview}</p>
                            )}

                            {movie.genres && movie.genres.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                    {movie.genres.map((g) => (
                                        <span
                                            key={g.id}
                                            className="rounded-full border border-zinc-700/80 bg-zinc-950/60 px-2.5 py-0.5 text-xs text-zinc-300"
                                        >
                                            {g.name}
                                        </span>
                                    ))}
                                </div>
                            )}

                            {movie.collections && movie.collections.length > 0 && (
                                <div className="flex items-center gap-2 text-xs text-zinc-400">
                                    <Layers className="size-3.5 text-zinc-500" />
                                    <span>
                                        Collection: {movie.collections.map((c) => c.name).join(', ')}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="space-y-3">
                        <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
                            Media Files ({mediaFiles.length})
                        </h3>
                        {mediaFiles.length === 0 ? (
                            <p className="text-sm text-zinc-500">No media files linked to this title.</p>
                        ) : (
                            mediaFiles.map((mf) => (
                                <MediaFileMetadataCard
                                    key={mf.id}
                                    mf={mf}
                                    onRelink={(file) => setRelinkingFile(file)}
                                    onUnlinked={() => {
                                        queryClient.invalidateQueries({ queryKey: getMovieByIdQueryKey({ path: { id: titleId } }) })
                                        queryClient.invalidateQueries({ queryKey: getMediaFileCreditsQueryKey({ path: { id: mf.id } }) })
                                        queryClient.invalidateQueries({ queryKey: getMoviesInfiniteQueryKey() })
                                        queryClient.invalidateQueries({ queryKey: getHomeQueryKey() })
                                        queryClient.invalidateQueries({ queryKey: getUnmatchedMediaQueryKey() })
                                    }}
                                />
                            ))
                        )}
                    </div>
                </div>
            )}

            {relinkingFile && (
                <MatchMediaDialog
                    file={relinkingFile}
                    initialTitle={relinkingFile.parsed_title || movie?.title || ''}
                    initialYear={
                        relinkingFile.parsed_year
                            ? String(relinkingFile.parsed_year)
                            : movie?.release_date
                              ? movie.release_date.slice(0, 4)
                              : ''
                    }
                    dialogTitle="Relink Media File to TMDB"
                    actionLabel="Relink Movie"
                    onClose={() => setRelinkingFile(null)}
                    onMatched={(newMovieId) => {
                        const relinkedId = relinkingFile.id
                        setRelinkingFile(null)
                        queryClient.invalidateQueries({ queryKey: getMovieByIdQueryKey({ path: { id: titleId } }) })
                        queryClient.invalidateQueries({ queryKey: getMovieByIdQueryKey({ path: { id: newMovieId } }) })
                        queryClient.invalidateQueries({ queryKey: getMediaFileCreditsQueryKey({ path: { id: relinkedId } }) })
                        queryClient.invalidateQueries({ queryKey: getMoviesInfiniteQueryKey() })
                        queryClient.invalidateQueries({ queryKey: getHomeQueryKey() })
                    }}
                />
            )}
        </MaoScrollArea>
    )
}
