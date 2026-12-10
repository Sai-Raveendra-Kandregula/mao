import { memo, useEffect } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Film, Play } from 'lucide-react'
import { Carousel, CarouselContent, CarouselItem } from '#components/ui/carousel'
import { FocusContext, useFocusable } from '#lib/spatial-navigation'
import { cn } from 'cn'
import type { WatchProgressItem } from '../../api/generated/types/WatchProgressItem'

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

  const { ref, focused } = useFocusable({
    focusKey: `CONTINUE_WATCHING_${item.movie_id}`,
    onEnterPress: handleOpenPlayer,
  })

  useEffect(() => {
    if (focused && ref.current) {
      ref.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'start',
      })
    }
  }, [focused, ref])

  return (
    <CarouselItem
      className={cn(
        'basis-45 pl-8 sm:basis-55 md:basis-65 lg:basis-75',
        'hover:scale-104 focus-within:scale-104',
        'transition-transform duration-150 ease-out will-change-transform transform-gpu'
      )}
    >
      <div
        ref={ref}
        tabIndex={0}
        onClick={handleOpenPlayer}
        className={cn(
          'group block select-none focus:outline-none! cursor-pointer',
          'scroll-ml-8 lg:scroll-ml-16 scroll-mr-8 lg:scroll-mr-16',
          'will-change-transform transition-transform duration-250 ease-out transform-gpu',
          'focus:scale-104'
        )}
      >
        <div
          className={cn(
            'relative aspect-2/3 w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900 shadow-sm',
            focused && 'border-4 border-white',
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
              focused ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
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
          <div className="mt-0.5 flex items-center justify-between text-xs text-zinc-400">
            <span>{timeLeft}</span>
          </div>
        </div>
      </div>
    </CarouselItem>
  )
})

export const ContinueWatchingSection = memo(function ContinueWatchingSection({
  items,
}: {
  items: WatchProgressItem[]
}) {
  const { ref: sectionRef, focusKey } = useFocusable({
    focusKey: 'SECTION_CONTINUE_WATCHING',
    saveLastFocusedChild: true,
    trackChildren: true,
  })

  return (
    <FocusContext.Provider value={focusKey}>
      <section ref={sectionRef} className="pt-2 min-w-0 overflow-x-visible *:px-8 lg:*:px-16">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4 px-8 lg:px-16">
          <div className="flex items-center gap-3">
            <Play className="h-5 w-5 text-amber-400" />
            <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
              Continue Watching
            </h2>
          </div>
        </div>

        <div className="relative w-full px-0!">
          <Carousel
            opts={{
              align: 'start',
              dragFree: true,
              watchFocus: false,
            }}
            className="w-full max-w-screen"
          >
            <CarouselContent className="py-4 overflow-visible first:ml-8 after:block after:w-8 after:shrink-0 lg:after:w-16">
              {items.map((item) => (
                <ContinueWatchingItem key={`${item.movie_id}-${item.media_file_id}`} item={item} />
              ))}
            </CarouselContent>
          </Carousel>
        </div>
      </section>
    </FocusContext.Provider>
  )
})
