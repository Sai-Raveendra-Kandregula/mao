import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '#components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '#components/ui/dialog'
import { formatAudioTrackLabel, formatSubtitleTrackLabel } from '#lib/player-formatting'

function useDialogListNavigation({
  open,
  itemCount,
  initialIndex,
  onSelectIndex,
  onClose,
}: {
  open: boolean
  itemCount: number
  initialIndex: number
  onSelectIndex: (index: number) => void
  onClose: () => void
}) {
  const [activeIndex, setActiveIndex] = useState(initialIndex)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (open) {
      setActiveIndex(initialIndex)
      const timer = setTimeout(() => {
        itemRefs.current[initialIndex]?.focus()
        itemRefs.current[initialIndex]?.scrollIntoView({ block: 'nearest' })
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [open, initialIndex, itemCount])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (e: KeyboardEvent) => {
      const keyCode = e.keyCode

      if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        onClose()
        return
      }

      if (keyCode === 40 || e.key === 'ArrowDown' || e.key === 'Down') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        setActiveIndex((prev) => {
          const next = Math.min(itemCount - 1, prev + 1)
          itemRefs.current[next]?.focus()
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' })
          return next
        })
        return
      }

      if (keyCode === 38 || e.key === 'ArrowUp' || e.key === 'Up') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        setActiveIndex((prev) => {
          const next = Math.max(0, prev - 1)
          itemRefs.current[next]?.focus()
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' })
          return next
        })
        return
      }

      if (keyCode === 13 || keyCode === 28 || e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        onSelectIndex(activeIndex)
        return
      }

      if (
        keyCode === 37 ||
        keyCode === 39 ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'Left' ||
        e.key === 'Right' ||
        e.key === 'Tab' ||
        e.key === ' '
      ) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, activeIndex, itemCount, onSelectIndex, onClose])

  return { activeIndex, setActiveIndex, itemRefs }
}

export function AudioTrackDialog({
  open,
  onOpenChange,
  containerRef,
  audioTracks,
  selectedAudioTrackId,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  containerRef: React.RefObject<HTMLDivElement | null>
  audioTracks?: Array<{ id: number; codec?: string | null; channels?: string | null; track_name?: string | null; language?: string | null }>
  selectedAudioTrackId?: number
  onSelect: (id: number) => void
}) {
  const tracks = audioTracks || []
  const initialIndex = Math.max(0, tracks.findIndex((t) => t.id === selectedAudioTrackId))
  const { activeIndex, setActiveIndex, itemRefs } = useDialogListNavigation({
    open,
    itemCount: tracks.length,
    initialIndex,
    onSelectIndex: (idx) => {
      if (tracks[idx]) onSelect(tracks[idx].id)
    },
    onClose: () => onOpenChange(false),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent container={containerRef} className="max-h-160 w-[min(30rem,calc(100%-2rem))] sm:max-w-[30rem]">
        <DialogHeader>
          <DialogTitle>Audio Tracks</DialogTitle>
        </DialogHeader>
        <div className="min-w-0 max-h-96 overflow-y-auto px-3 py-2">
          <div className="w-full min-w-0 grid grid-cols-1 gap-2 h-min">
            {tracks.length === 0 ? (
              <p className="py-4 text-center text-sm text-zinc-400">No audio tracks available.</p>
            ) : (
              tracks.map((a, idx) => {
                const isSelected = selectedAudioTrackId === a.id
                const isFocused = activeIndex === idx
                const label = formatAudioTrackLabel(a)
                return (
                  <Button
                    key={a.id}
                    ref={(el) => { itemRefs.current[idx] = el }}
                    variant="ghost"
                    size="list-item"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => onSelect(a.id)}
                    className={cn(
                      'w-full min-w-0 overflow-hidden cursor-pointer transition-all justify-start',
                      isFocused && 'ring-2 ring-white scale-102 bg-white/20 text-white font-semibold'
                    )}
                  >
                    {isSelected && <Check className="mr-2 shrink-0" />}
                    <span className="truncate">{label}</span>
                  </Button>
                )
              })
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function SubtitleTrackDialog({
  open,
  onOpenChange,
  containerRef,
  subtitleTracks,
  selectedSubTrackId,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  containerRef: React.RefObject<HTMLDivElement | null>
  subtitleTracks?: Array<{ id: number; track_name?: string | null; language?: string | null; format?: string | null; is_sdh?: boolean | null; is_forced?: boolean | null }>
  selectedSubTrackId?: number
  onSelect: (id?: number) => void
}) {
  const tracks = (subtitleTracks || []).filter((t) => !t.is_forced)
  const totalCount = tracks.length + 1
  const initialIndex = selectedSubTrackId === undefined ? 0 : Math.max(0, tracks.findIndex((t) => t.id === selectedSubTrackId) + 1)
  const { activeIndex, itemRefs } = useDialogListNavigation({
    open,
    itemCount: totalCount,
    initialIndex,
    onSelectIndex: (idx) => {
      if (idx === 0) onSelect(undefined)
      else if (tracks[idx - 1]) onSelect(tracks[idx - 1].id)
    },
    onClose: () => onOpenChange(false),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent container={containerRef} className="max-h-160 w-[min(30rem,calc(100%-2rem))] sm:max-w-[30rem]">
        <DialogHeader>
          <DialogTitle>Subtitle Tracks</DialogTitle>
        </DialogHeader>
        <div className="min-w-0 max-h-96 overflow-y-auto px-3 py-2">
          <div className="w-full min-w-0 grid grid-cols-1 gap-2 h-min">
            <Button
              ref={(el) => { itemRefs.current[0] = el }}
              variant="ghost"
              size="list-item"
              onClick={() => onSelect(undefined)}
              className={cn(
                'w-full min-w-0 overflow-hidden cursor-pointer transition-all justify-start',
                activeIndex === 0 && 'ring-2 ring-white scale-102 bg-white/20 text-white font-semibold'
              )}
            >
              {selectedSubTrackId === undefined && <Check className="mr-2 shrink-0" />}
              <span className="truncate">Off</span>
            </Button>
            {tracks.map((s, idx) => {
              const itemIndex = idx + 1
              const isSelected = selectedSubTrackId === s.id
              const isFocused = activeIndex === itemIndex
              const label = formatSubtitleTrackLabel(s)
              return (
                <Button
                  key={s.id}
                  ref={(el) => { itemRefs.current[itemIndex] = el }}
                  variant="ghost"
                  size="list-item"
                  onClick={() => onSelect(s.id)}
                  className={cn(
                    'w-full min-w-0 overflow-hidden cursor-pointer transition-all justify-start',
                    isFocused && 'ring-2 ring-white scale-102 bg-white/20 text-white font-semibold'
                  )}
                >
                  {isSelected && <Check className="mr-2 shrink-0" />}
                  <span className="truncate">{label}</span>
                </Button>
              )
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function VersionDialog({
  open,
  onOpenChange,
  containerRef,
  mediaFiles,
  selectedMediaId,
  onSelect,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  containerRef: React.RefObject<HTMLDivElement | null>
  mediaFiles: Array<any>
  selectedMediaId?: number
  onSelect: (id: number) => void
}) {
  const initialIndex = Math.max(0, mediaFiles.findIndex((f) => f.id === selectedMediaId))
  const { activeIndex, setActiveIndex, itemRefs } = useDialogListNavigation({
    open,
    itemCount: mediaFiles.length,
    initialIndex,
    onSelectIndex: (idx) => {
      if (mediaFiles[idx]) onSelect(mediaFiles[idx].id)
    },
    onClose: () => onOpenChange(false),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent container={containerRef} className="max-h-160 w-[min(30rem,calc(100%-2rem))] sm:max-w-[30rem]">
        <DialogHeader>
          <DialogTitle>Media File Versions</DialogTitle>
        </DialogHeader>
        <div className="min-w-0 max-h-96 overflow-y-auto px-3 py-2">
          <div className="w-full min-w-0 grid grid-cols-1 gap-2 h-min">
            {mediaFiles.map((f, idx) => {
              const isSelected = selectedMediaId === f.id
              const isFocused = activeIndex === idx
              const sizeLabel =
                typeof f.file_size === 'number' && f.file_size > 0
                  ? `${(f.file_size / (1024 * 1024 * 1024)).toFixed(1)} GB`
                  : 'Unknown size'
              const text = f.label
                ? `${f.label} (${f.resolution_label || f.resolution || 'Original'} • ${sizeLabel})`
                : `${f.resolution_label || f.resolution || 'Original'} - ${f.file_name} (${sizeLabel})`
              return (
                <Button
                  key={f.id}
                  ref={(el) => { itemRefs.current[idx] = el }}
                  variant="ghost"
                  size="list-item"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => onSelect(f.id)}
                  className={cn(
                    'w-full min-w-0 overflow-hidden cursor-pointer transition-all justify-start',
                    isFocused && 'ring-2 ring-white scale-102 bg-white/20 text-white font-semibold'
                  )}
                >
                  {isSelected && <Check className="mr-2 shrink-0" />}
                  <span className="truncate">{text}</span>
                </Button>
              )
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
