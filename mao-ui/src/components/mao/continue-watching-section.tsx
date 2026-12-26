import { memo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'
import type { ShowSummary } from '../../api/generated/types/ShowSummary'
import { MovieItem } from './movie-item'
import { MaoCarousel } from './perf-components/CSSCarousel'

type ContinueWatchingItem = MovieSummary | ShowSummary

function isShowSummary(item: ContinueWatchingItem): item is ShowSummary {
  return 'name' in item && !('title' in item)
}

export const ContinueWatchingSection = memo(function ContinueWatchingSection({
  movies,
}: {
  movies: ContinueWatchingItem[]
}) {
  const navigate = useNavigate()
  if (!movies || movies.length === 0) return null

  return (
    <section className="pt-2 min-w-0 overflow-x-visible *:px-8 lg:*:px-16 h-[37.5vh] grid grid-cols-1 grid-rows-[auto_1fr]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 px-8 lg:px-16">
        <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">
          Continue Watching
        </h2>
      </div>

      <div className="relative w-full min-h-0 h-full px-0!">
        <MaoCarousel id="SECTION_CONTINUE_WATCHING" 
          windowClassName="w-full h-full mx-0 px-8 lg:px-16"
          containerClassName='*:w-auto h-full'
          autoSizeChildren={false}
          >
          {movies.map((entry, idx) => {
            if (isShowSummary(entry)) {
              const nu = entry.next_up
              const epLabel = nu
                ? `S${String(nu.season_number).padStart(2, '0')}E${String(nu.episode_number).padStart(2, '0')}`
                : ''
              const displayMovie: MovieSummary = {
                id: entry.id,
                title: epLabel ? `${entry.name} · ${epLabel}` : entry.name,
                overview: entry.overview,
                release_date: entry.first_air_date,
                vote_average: entry.vote_average,
                images: entry.images,
                watch_progress:
                  nu && nu.duration_seconds && nu.position_seconds !== undefined
                    ? {
                        movie_id: entry.id,
                        media_file_id: nu.media_file_id ?? undefined,
                        position_seconds: nu.position_seconds,
                        duration_seconds: nu.duration_seconds,
                        completed: false,
                        updated_at: nu.updated_at ?? '',
                      }
                    : undefined,
              }
              return (
                <MovieItem
                  key={`show-${entry.id}`}
                  movie={displayMovie}
                  index={idx}
                  from="continue_watching"
                  showProgress
                  orientation='landscape'
                  cardClassName='h-full'
                  onSelect={() => {
                    if (nu?.episode_id) {
                      void navigate({
                        to: '/play',
                        search: {
                          title_id: entry.id,
                          episode_id: nu.episode_id,
                        },
                      })
                    } else {
                      void navigate({
                        to: '/show-{$show_id}',
                        params: { show_id: String(entry.id) },
                      })
                    }
                  }}
                />
              )
            }
            return (
              <MovieItem
                key={entry.id}
                movie={entry}
                index={idx}
                from="continue_watching"
                showProgress
                playOnEnter
                orientation='landscape'
                cardClassName='h-full'
              />
            )
          })}
        </MaoCarousel>
      </div>
    </section>
  )
})
