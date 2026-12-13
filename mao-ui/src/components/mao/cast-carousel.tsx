import { memo } from 'react'
import { User } from 'lucide-react'
import { cn } from 'cn'
import type { GetMovieByIdStatus200 } from '../../api/generated/types/GetMovieById'
import { MaoCarousel } from './perf-components/CSSCarousel'
import { FocusableCard } from './focusable-div'

export interface CastCarouselProps {
    cast: NonNullable<GetMovieByIdStatus200['cast']>
    limit?: number
}

export const CastCarousel = memo(function CastCarousel({
    cast,
    limit = 24,
}: CastCarouselProps) {
    if (!cast || cast.length === 0) return null

    return (
        <section className="mb-12 w-full min-w-0 space-y-4">
            <div className="flex items-center justify-between px-8 lg:px-16">
                <h2 className="text-2xl font-bold tracking-tight text-white">Cast</h2>
            </div>

            <div className="relative w-full">
                <MaoCarousel
                    id='TITLE_CAST_SECTION'
                    windowClassName='w-full mx-0 px-8 lg:px-16'
                >
                    {cast.slice(0, limit).map((member) => (
                        <FocusableCard
                            key={member.id}
                            focusKey={`CAST_MEMBER_${member.id}`}
                            className="w-40! sm:w-44! md:w-48! shrink-0 min-w-0"
                        >
                            <div className="flex w-full min-w-0 flex-col">
                                <div
                                    className={cn(
                                        'relative aspect-2/3 w-full overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900 shadow-md',
                                        'group-data-[focused=true]:border-4 group-data-[focused=true]:border-white',
                                        'group-hover:border-4 group-hover:border-white'
                                    )}
                                >
                                    {member.profile_url ? (
                                        <img
                                            src={member.profile_url}
                                            alt={member.name}
                                            className="h-full w-full object-cover transition-opacity duration-300"
                                            loading="lazy"
                                        />
                                    ) : (
                                        <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 text-zinc-600">
                                            <User className="h-10 w-10 stroke-1 text-zinc-500" />
                                            <span className="mt-2 px-2 text-center text-xs text-zinc-500">
                                                No Photo
                                            </span>
                                        </div>
                                    )}
                                </div>
                                <div className="mt-2.5 w-full min-w-0 px-0.5">
                                    <p className="line-clamp-2 break-words text-sm font-medium leading-snug text-zinc-100 transition-colors group-hover:text-amber-400">
                                        {member.name}
                                    </p>
                                    <p className="mt-0.5 truncate text-xs text-zinc-400">
                                        {member.character}
                                    </p>
                                </div>
                            </div>
                        </FocusableCard>
                    ))}
                </MaoCarousel>
            </div>
        </section>
    )
})
