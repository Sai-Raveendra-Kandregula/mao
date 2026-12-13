import { useEffect, useRef } from 'react'
import { User } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '#components/ui/dialog'
import { Field, FieldDescription, FieldGroup } from '#components/ui/field'
import { Label } from '#components/ui/label'
import { MaoScrollArea, useMaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { setFocus, useFocusable } from '#lib/spatial-navigation'
import { formatDuration } from '../../utils/time'
import { formatBytes } from '../../utils/size'
import type { GetMovieByIdStatus200 } from '../../api/generated/types/GetMovieById'

export interface TitleInfoDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    movie?: GetMovieByIdStatus200
}

function TitleInfoScrollableContent({
    open,
    scrollByRef,
    children,
}: {
    open: boolean
    scrollByRef: React.MutableRefObject<((deltaY: number) => void) | null>
    children: React.ReactNode
}) {
    const maoScroll = useMaoScrollArea()
    useEffect(() => {
        scrollByRef.current = maoScroll ? (deltaY) => maoScroll.scrollBy(deltaY) : null
        return () => {
            scrollByRef.current = null
        }
    }, [maoScroll, scrollByRef])

    const { ref: dialogContentRef } = useFocusable({
        focusKey: 'TITLE_INFO_CONTENT',
        isFocusBoundary: true,
        focusable: open,
        onArrowPress: (direction) => {
            if (maoScroll) {
                if (direction === 'down') {
                    maoScroll.scrollBy(160)
                    return false
                }
                if (direction === 'up') {
                    maoScroll.scrollBy(-160)
                    return false
                }
            }
            return false
        },
    })

    useEffect(() => {
        if (open) {
            maoScroll?.scrollToTop(true)
        }
    }, [open, maoScroll])

    return (
        <div
            ref={dialogContentRef}
            tabIndex={-1}
            data-mao-no-focus-scroll="true"
            className="w-full outline-none"
        >
            {children}
        </div>
    )
}

export function TitleInfoDialog({ open, onOpenChange, movie }: TitleInfoDialogProps) {
    const prevOpenRef = useRef(false)
    const dialogViewportRef = useRef<HTMLDivElement | null>(null)
    const scrollByRef = useRef<((deltaY: number) => void) | null>(null)

    useEffect(() => {
        if (open) {
            const timer = setTimeout(() => {
                if (dialogViewportRef.current) {
                    dialogViewportRef.current.scrollTop = 0
                }
                setFocus('TITLE_INFO_CONTENT')
                dialogViewportRef.current?.focus({ preventScroll: true })
            }, 50)
            return () => clearTimeout(timer)
        }
    }, [open])

    useEffect(() => {
        if (!open) return

        const handleDialogKeyDown = (e: KeyboardEvent) => {
            const keyCode = e.keyCode

            if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
                e.preventDefault()
                e.stopPropagation()
                onOpenChange(false)
                return
            }

            if (keyCode === 40 || e.key === 'ArrowDown' || e.key === 'Down') {
                e.preventDefault()
                scrollByRef.current?.(160)
            } else if (keyCode === 38 || e.key === 'ArrowUp' || e.key === 'Up') {
                e.preventDefault()
                scrollByRef.current?.(-160)
            }
        }

        window.addEventListener('keydown', handleDialogKeyDown, true)
        return () => window.removeEventListener('keydown', handleDialogKeyDown, true)
    }, [open, onOpenChange])

    useEffect(() => {
        if (prevOpenRef.current && !open) {
            setFocus('TITLE_ACTION_INFO')
        }
        prevOpenRef.current = open
    }, [open])

    useEffect(() => {
        const handleClose = () => {
            if (open) {
                onOpenChange(false)
            }
        }
        window.addEventListener('mao:close-dialog', handleClose)
        return () => window.removeEventListener('mao:close-dialog', handleClose)
    }, [open, onOpenChange])

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent showCloseButton={false} className="grid-rows-[auto_1fr] h-[85vh] w-full min-w-[50vw] bg-muted">
                <DialogHeader className="shrink min-h-0 p-6">
                    <DialogTitle className="text-2xl font-bold">
                        {movie?.title}
                    </DialogTitle>
                    <DialogDescription>
                        {(movie?.genres || []).map((g) => g.name).join(' • ')}
                    </DialogDescription>
                </DialogHeader>
                <div className="h-full flex-1 min-h-0 overflow-hidden px-6 pb-6">
                    <MaoScrollArea
                        viewportRef={dialogViewportRef}
                        className="h-full flex-1 text-base"
                        contentClassName="pr-1"
                    >
                        <TitleInfoScrollableContent open={open} scrollByRef={scrollByRef}>
                        <p>{movie?.overview}</p>
                        {movie?.release_date && (
                            <div className="mt-2 flex items-center gap-1 text-muted-foreground">
                                {new Date(movie.release_date).toLocaleDateString('en-US', {
                                    month: 'short',
                                    day: '2-digit',
                                    year: 'numeric',
                                })}
                            </div>
                        )}
                        <div className="mt-4">
                            <b className="text-lg scale-105">Information</b>
                            <FieldGroup className="mt-3">
                                <Field>
                                    <Label className="text-base">Release Date</Label>
                                    <FieldDescription className="text-base">
                                        {movie?.release_date
                                            ? new Date(movie.release_date).toLocaleDateString('en-US', {
                                                month: 'short',
                                                day: '2-digit',
                                                year: 'numeric',
                                            })
                                            : 'N/A'}
                                    </FieldDescription>
                                </Field>
                                <Field>
                                    <Label className="text-base">Runtime</Label>
                                    <FieldDescription className="text-base">
                                        {movie?.runtime} mins
                                    </FieldDescription>
                                </Field>
                            </FieldGroup>
                        </div>

                        {/* Cast subsection in Information dialog */}
                        {(movie?.cast || []).length > 0 && (
                            <div className="mt-6">
                                <b className="text-lg">Cast Members</b>
                                <div className="mt-3 grid grid-cols-2 gap-2.5 overflow-y-auto pr-1">
                                    {movie?.cast.slice(0, 16).map((c) => (
                                        <div
                                            key={c.id}
                                            className="flex items-center gap-2.5 rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-4"
                                        >
                                            {c.profile_url ? (
                                                <img
                                                    src={c.profile_url}
                                                    alt={c.name}
                                                    className="h-14 w-14 shrink-0 rounded-full object-cover"
                                                    loading="lazy"
                                                />
                                            ) : (
                                                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-500">
                                                    <User className="h-8 w-8" />
                                                </div>
                                            )}
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-sm font-semibold text-zinc-200">
                                                    {c.name}
                                                </p>
                                                <p className="truncate text-sm text-zinc-400">{c.character}</p>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Media Sources & MediaInfo Badges */}
                        {(movie?.media_files || []).length > 0 && (
                            <div className="mt-6">
                                <div className="mb-4 flex items-center justify-between">
                                    <div>
                                        <h2 className="text-lg font-bold tracking-tight text-white">Media Sources</h2>
                                        <p className="mt-1 text-xs text-zinc-400">
                                            {(movie?.media_files || []).length} physical file{(movie?.media_files || []).length > 1 ? 's' : ''} mapped to this movie
                                        </p>
                                    </div>
                                </div>

                                <div className="space-y-3">
                                    {(movie?.media_files || []).map((file) => (
                                        <div
                                            key={file.id}
                                            className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-4 transition-colors hover:border-zinc-700"
                                        >
                                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                                <div className="min-w-0 flex-1">
                                                    <p className="truncate font-semibold text-zinc-200 text-sm">
                                                        {file.file_name}
                                                    </p>
                                                    <p className="truncate font-mono text-xs text-zinc-500 mt-0.5">
                                                        {file.file_path}
                                                    </p>
                                                </div>
                                                <span className="shrink-0 font-mono text-xs text-zinc-400">
                                                    {formatBytes(file.file_size)}
                                                </span>
                                            </div>

                                            {/* Stream Badges */}
                                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                                                {file.resolution_label && (
                                                    <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-300">
                                                        {file.resolution_label}
                                                    </span>
                                                )}
                                                {file.resolution && (
                                                    <span className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-xs font-mono text-zinc-300">
                                                        {file.resolution}
                                                    </span>
                                                )}
                                                {(file.video_codec || []).map((vt) => (
                                                    <span key={vt.id} className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-xs font-mono text-zinc-300">
                                                        {vt.codec}
                                                        {vt.bitrate ? ` • ${(vt.bitrate / 1000000).toFixed(1)} Mbps` : ''}
                                                    </span>
                                                ))}
                                                {file.hdr_format && file.hdr_format !== 'SDR' && (
                                                    <span className="rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 text-xs font-medium text-purple-300">
                                                        {file.hdr_format}
                                                    </span>
                                                )}
                                                {(file.audio_codec || []).map((at) => (
                                                    <span key={at.id} className="rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-300">
                                                        {at.codec} {at.channels ? `(${at.channels})` : ''}
                                                        {at.bitrate ? ` • ${(at.bitrate / 1000).toFixed(0)} kbps` : ''}
                                                    </span>
                                                ))}
                                                {file.duration_seconds ? (
                                                    <span className="rounded-md border border-zinc-700/60 bg-zinc-800/60 px-2 py-0.5 text-xs text-zinc-400">
                                                        {formatDuration(file.duration_seconds)}
                                                    </span>
                                                ) : null}
                                                <span className="rounded-md border border-zinc-700/60 bg-zinc-800/60 px-2 py-0.5 text-xs uppercase text-zinc-400">
                                                    {file.extension}
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                        </TitleInfoScrollableContent>
                    </MaoScrollArea>
                </div>
            </DialogContent>
        </Dialog>
    )
}
