import { memo, useCallback, useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { User } from 'lucide-react'
import { cn } from 'cn'
import type { GetMovieByIdStatus200 } from '../../api/generated/types/GetMovieById'
import { MaoCarousel } from './perf-components/CSSCarousel'
import { FocusableCard } from './focusable-div'

export interface CastCarouselProps {
    cast: NonNullable<GetMovieByIdStatus200['cast']>
    limit?: number
    onArrowPress?: (direction: string) => boolean
}

export interface CrewCarouselProps {
    crew: NonNullable<GetMovieByIdStatus200['crew']>
    limit?: number
    onArrowPress?: (direction: string) => boolean
}

const CREW_JOB_LABELS: Record<string, string> = {
    director: 'Director',
    'original music composer': 'Music Director',
    'music director': 'Music Director',
    music: 'Music Director',
    composer: 'Music Director',
    writer: 'Writer',
    screenplay: 'Writer',
    story: 'Writer',
    screenwriter: 'Writer',
}

interface PersonCreditItem {
    id: number
    name: string
    role: string
    profile_url?: string | null
    popularity: number
}

function mergeCreditItems(
    entries: Array<{ id: number; name: string; role: string; profile_url?: string | null; popularity?: number | null }>,
    limit: number
): PersonCreditItem[] {
    const byId = new Map<
        number,
        {
            id: number
            name: string
            roles: string[]
            profile_url?: string | null
            popularity: number
        }
    >()

    for (const entry of entries) {
        const role = entry.role.trim()
        const pop = entry.popularity ?? 0
        const existing = byId.get(entry.id)
        if (existing) {
            if (role && !existing.roles.includes(role)) {
                existing.roles.push(role)
            }
            if (!existing.profile_url && entry.profile_url) {
                existing.profile_url = entry.profile_url
            }
            if (pop > existing.popularity) {
                existing.popularity = pop
            }
        } else {
            byId.set(entry.id, {
                id: entry.id,
                name: entry.name,
                roles: role ? [role] : [],
                profile_url: entry.profile_url,
                popularity: pop,
            })
        }
    }

    const merged: PersonCreditItem[] = Array.from(byId.values()).map((entry) => ({
        id: entry.id,
        name: entry.name,
        role: entry.roles.join(', '),
        profile_url: entry.profile_url,
        popularity: entry.popularity,
    }))

    return merged.slice(0, limit)
}

interface PersonCarouselProps {
    title: string
    carouselId: string
    focusKeyPrefix: string
    items: PersonCreditItem[]
    onArrowPress?: (direction: string) => boolean
}

const PersonCarousel = memo(function PersonCarousel({
    title,
    carouselId,
    focusKeyPrefix,
    items,
    onArrowPress,
}: PersonCarouselProps) {
    const navigate = useNavigate()

    const handleSelectPerson = useCallback(
        (personId: number) => {
            void navigate({
                to: '/',
                search: (prev) => ({
                    ...prev,
                    title_id: undefined,
                    person_id: personId,
                    fromTrigger: `person_${personId}`,
                }),
            })
        },
        [navigate]
    )

    if (items.length === 0) return null

    return (
        <section className="mb-12 w-full min-w-0 space-y-4">
            <div className="flex items-center justify-between px-8 lg:px-16">
                <h2 className="text-xl font-bold tracking-tight text-white md:text-2xl">{title}</h2>
            </div>

            <div className="relative w-full">
                <MaoCarousel
                    id={carouselId}
                    windowClassName='w-full mx-0 px-8 lg:px-16'
                    autoSizeChildren={false}
                >
                    {items.map((member) => (
                        <FocusableCard
                            key={member.id}
                            focusKey={`${focusKeyPrefix}${member.id}`}
                            onArrowPress={onArrowPress}
                            onEnterPress={() => handleSelectPerson(member.id)}
                            className="w-40! sm:w-44! md:w-48! shrink-0 min-w-0 cursor-pointer"
                        >
                            <div
                                onClick={() => handleSelectPerson(member.id)}
                                className="flex w-full min-w-0 flex-col"
                            >
                                <div
                                    className={cn(
                                        'relative aspect-2/3 w-full overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900 shadow-md',
                                        'group-data-[focused=true]:border-4 group-data-[focused=true]:border-white',
                                        'group-hover:border-4 group-hover:border-white'
                                    )}
                                >
                                    {member.profile_url ? (
                                        <img
                                            src={member.profile_url}
                                            alt={member.name}
                                            className="h-full w-full object-cover transition-opacity duration-300"
                                            loading="eager"
                                            decoding='async'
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
                                    <p className="line-clamp-2 wrap-break-word text-sm font-medium leading-snug text-zinc-100 transition-colors group-hover:text-amber-400">
                                        {member.name}
                                    </p>
                                    <p className="mt-0.5 truncate text-xs text-zinc-400">
                                        {member.role}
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

export const CastCarousel = memo(function CastCarousel({
    cast,
    limit = 24,
    onArrowPress,
}: CastCarouselProps) {
    const items = useMemo(
        () =>
            mergeCreditItems(
                cast.map((member) => ({
                    id: member.id,
                    name: member.name,
                    role: member.character,
                    profile_url: member.profile_url,
                    popularity: member.popularity,
                })),
                limit
            ),
        [cast, limit]
    )

    return (
        <PersonCarousel
            title="Cast"
            carouselId="TITLE_CAST_SECTION"
            focusKeyPrefix="CAST_MEMBER_"
            items={items}
            onArrowPress={onArrowPress}
        />
    )
})

export const CrewCarousel = memo(function CrewCarousel({
    crew,
    limit = 24,
    onArrowPress,
}: CrewCarouselProps) {
    const items = useMemo(() => {
        const filtered = crew.flatMap((member) => {
            const label = CREW_JOB_LABELS[member.job.trim().toLowerCase()]
            if (!label) return []
            return [
                {
                    id: member.id,
                    name: member.name,
                    role: label,
                    profile_url: member.profile_url,
                    popularity: member.popularity,
                },
            ]
        })
        return mergeCreditItems(filtered, limit)
    }, [crew, limit])

    return (
        <PersonCarousel
            title="Crew"
            carouselId="TITLE_CREW_SECTION"
            focusKeyPrefix="CREW_MEMBER_"
            items={items}
            onArrowPress={onArrowPress}
        />
    )
})
