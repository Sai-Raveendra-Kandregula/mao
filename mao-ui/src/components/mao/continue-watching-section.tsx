import { memo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Film, Play } from 'lucide-react'
import { cn } from 'cn'
import type { WatchProgressItem } from '../../api/generated/types/WatchProgressItem'
import { MaoCarousel } from './perf-components/CSSCarousel'
import { FocusableCard } from './focusable-div'

function formatTimeRemaining(remainingSeconds: number) {
  if (remainingSeconds <= 0) return '0m left'
  const totalMins = Math.ceil(remainingSeconds / 60)
  const hrs = Math.floor(totalMins / 60)
  const mins = totalMins % 60
  if (hrs > 0) {
    return mins > 0 ? `${hrs}h ${mins}m left` : `${hrs}h left`
  }
  return `${mins}m left`
}

const ContinueWatchingItem = memo(function ContinueWatchingItem({ item }: { item: WatchProgressItem }) {
  const navigate = useNavigate()
  const percent = Math.min(100, Math.round((item.position_seconds / (item.duration_seconds || 1)) * 100))
  const remainingSeconds = Math.max(0, (item.duration_seconds || 0) - (item.position_seconds || 0))
  const timeLeft = formatTimeRemaining(remainingSeconds)

  const handleOpenPlayer = () => {
    navigate({
      to: '/play',
      search: {
        title_id: item.movie_id,
        mediaId: item.media_file_id ?? undefined,
        audio: item.audio_track_id ?? undefined,
        sub: item.subtitle_track_id ?? undefined,
        from_start: false,
      },
    })
  }

  return (
    <FocusableCard
      focusKey={`CONTINUE_WATCHING_${item.movie_id}`}
      onEnterPress={handleOpenPlayer}
    >
      <div
        className={cn(
          'relative aspect-2/3 w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900 shadow-sm',
          'group-hover:border-4 group-hover:border-white',
          'group-focus:border-4 group-focus:border-white'
        )}
      >
        {item.poster_path ? (
          <img
            src={item.poster_path.startsWith('/images') ? item.poster_path : `/images${item.poster_path}`}
            alt={item.title || 'Movie'}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center">
            <Film className="h-10 w-10 text-zinc-600" />
            <span className="mt-2 text-xs font-medium text-zinc-400">
              {item.title}
            </span>
          </div>
        )}

        {/* Play button overlay */}
        <div
          className={cn(
            'absolute inset-0 flex items-center justify-center bg-black/40 transition-opacity',
            'opacity-0 group-hover:opacity-100 group-focus:opacity-100'
          )}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-black shadow-lg">
            <Play className="h-5 w-5 fill-black ml-0.5" />
          </div>
        </div>

        {/* Progress bar at bottom */}
        <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-black/70 overflow-hidden">
          <div
            className="h-full bg-amber-400 transition-all"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      <div className="mt-3 px-1">
        <div className="mt-0.5 flex items-center justify-between text-xs text-zinc-400 opacity-0 group-hover:opacity-100 group-focus:opacity-100">
          <span>{timeLeft}</span>
        </div>
      </div>
    </FocusableCard>
  )
})

export const ContinueWatchingSection = memo(function ContinueWatchingSection({
  items,
}: {
  items: WatchProgressItem[]
}) {
  return (
    <section className="pt-2 min-w-0 overflow-x-visible *:px-8 lg:*:px-16">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 px-8 lg:px-16">
        <div className="flex items-center gap-3">
          <Play className="h-5 w-5 text-amber-400" />
          <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
            Continue Watching
          </h2>
        </div>
      </div>

      <div className="relative w-full px-0!">
        <MaoCarousel id='SECTION_CONTINUE_WATCHING' windowClassName='w-screen mx-0 px-8 lg:px-16'>
          {items.map((item) => (
            <ContinueWatchingItem key={`${item.movie_id}-${item.media_file_id}`} item={item} />
          ))}
        </MaoCarousel>
      </div>
    </section>
  )
})
