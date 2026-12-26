import { memo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Tv } from 'lucide-react'
import { FocusableCard } from '#components/mao/focusable-div'
import { MaoCarousel } from '#components/mao/perf-components/CSSCarousel'
import { saveCurrentHomeScroll } from '#lib/scroll-memory'
import type { ShowSummary } from '../../api/generated/types/ShowSummary'

export interface ShowSectionProps {
  title: string
  shows: ShowSummary[]
}

function formatEpisodeTag(season: number, episode: number): string {
  return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`
}

export const ShowSection = memo(function ShowSection({ title, shows }: ShowSectionProps) {
  const navigate = useNavigate()
  const sectionFocusKey = `SECTION_${title.replace(/\s+/g, '_').toUpperCase()}`

  if (!shows.length) return null

  return (
    <section className="pt-2 min-w-0 overflow-x-visible *:px-8 lg:*:px-16">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 px-8 lg:px-16">
        <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">{title}</h2>
      </div>

      <div className="relative w-full px-0!">
        <MaoCarousel id={sectionFocusKey} windowClassName="w-full mx-0 px-8 lg:px-16">
          {shows.map((show) => {
            const poster = show.images?.poster_url
            const nextUp = show.next_up
            const itemFocusKey = `SHOW_${show.id}`
            const openShow = () => {
              saveCurrentHomeScroll(itemFocusKey)
              void navigate({
                to: '/show-{$show_id}',
                params: { show_id: `${show.id}`, },
                search: { fromTrigger: itemFocusKey },
              })
            }

            return (
              <FocusableCard
                key={show.id}
                focusKey={itemFocusKey}
                onEnterPress={openShow}
                className="group block h-full select-none outline-none!"
              >
                <div onClick={openShow} className="cursor-pointer">
                  <div className="relative aspect-2/3 w-full overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900 shadow-lg transition-transform duration-200 group-hover:scale-[1.03] group-focus:border-4 group-focus:border-white">
                    {poster ? (
                      <img
                        src={poster}
                        alt={show.name}
                        loading="eager"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-zinc-900 text-zinc-600">
                        <Tv className="h-10 w-10" />
                      </div>
                    )}
                    {nextUp && (
                      <div className="absolute bottom-2 left-2 rounded bg-black/80 px-2 py-0.5 text-xs font-medium text-white tabular-nums backdrop-blur-sm">
                        {formatEpisodeTag(nextUp.season_number, nextUp.episode_number)}
                      </div>
                    )}
                  </div>
                  <p className="mt-2 truncate text-sm font-semibold text-zinc-100">{show.name}</p>
                  {show.first_air_date && (
                    <p className="text-xs text-zinc-400 tabular-nums">{show.first_air_date.slice(0, 4)}</p>
                  )}
                </div>
              </FocusableCard>
            )
          })}
        </MaoCarousel>
      </div>
    </section>
  )
})
