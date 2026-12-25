import { memo } from 'react'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'
import { MovieItem } from './movie-item'
import { MaoCarousel } from './perf-components/CSSCarousel'

export const ContinueWatchingSection = memo(function ContinueWatchingSection({
  movies,
}: {
  movies: MovieSummary[]
}) {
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
          {movies.map((movie, idx) => (
            <MovieItem
              key={movie.id}
              movie={movie}
              index={idx}
              from="continue_watching"
              showProgress
              playOnEnter
              orientation='landscape'
              // cardClassName='h-[20vh] xl:h-[18vh]'
              cardClassName='h-full'
            />
          ))}
        </MaoCarousel>
      </div>
    </section>
  )
})
