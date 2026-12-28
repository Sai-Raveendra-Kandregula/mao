import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { ArrowUpDown, Film, Filter, PlusCircle, RotateCcw, Search, Tv, X } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { TitleGrid } from '#components/mao/title-grid'
import { getCachedImageUrl } from '#lib/image-cache'
import { useGetMovieFilters } from '../../../api/generated/hooks/useGetMovieFilters'
import { useGetMoviesInfinite } from '../../../api/generated/hooks/useGetMoviesInfinite'
import { useGetShows } from '../../../api/generated/hooks/useGetShows'
import type { GetMoviesSortKey, GetMoviesWatchStatusKey } from '../../../api/generated/types/GetMovies'
import type { MovieSummary } from '../../../api/generated/types/MovieSummary'
import type { ShowSummary } from '../../../api/generated/types/ShowSummary'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'

const PAGE_SIZE = 50

export type LibraryFilterSearch = {
    q?: string
    sort?: GetMoviesSortKey
    genre?: string[]
    has_chapters?: boolean
    has_credits?: boolean
    has_subs?: boolean
    multi_audio?: boolean
    multiple_files?: boolean
    dolby_vision?: boolean
    container?: string[]
    resolution?: string[]
    hdr?: string[]
    video_codec?: string[]
    audio_format?: string[]
    audio_channels?: string[]
    audio_lang?: string[]
    sub_lang?: string[]
    watch_status?: GetMoviesWatchStatusKey
    decade?: string[]
    min_rating?: number
}

const DECADE_LABELS: Record<string, string> = {
    '2020s': '2020s',
    '2010s': '2010s',
    '2000s': '2000s',
    '1990s': '1990s',
    pre_1990: 'Pre-1990',
}

function FilterSection({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div className="space-y-2 border-t border-zinc-800/70 pt-3.5 first:border-t-0 first:pt-0">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                {title}
            </h3>
            {children}
        </div>
    )
}

function TriStateControl({
    label,
    value,
    onChange,
}: {
    label: string
    value: boolean | undefined
    onChange: (next: boolean | undefined) => void
}) {
    const options: { label: string; val: boolean | undefined }[] = [
        { label: 'Any', val: undefined },
        { label: 'Yes', val: true },
        { label: 'No', val: false },
    ]
    return (
        <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-300">{label}</span>
            <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950/70 p-0.5">
                {options.map((opt) => {
                    const active = value === opt.val
                    return (
                        <button
                            key={opt.label}
                            type="button"
                            onClick={() => onChange(opt.val)}
                            className={cn(
                                'cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
                                active
                                    ? 'bg-amber-400 text-zinc-950 font-semibold'
                                    : 'text-zinc-400 hover:text-white'
                            )}
                        >
                            {opt.label}
                        </button>
                    )
                })}
            </div>
        </div>
    )
}

function MultiPillGroup({
    options,
    selected,
    onToggle,
    labelMap,
}: {
    options: string[]
    selected: string[]
    onToggle: (val: string) => void
    labelMap?: Record<string, string>
}) {
    if (options.length === 0) return null
    return (
        <div className="flex flex-wrap gap-1.5">
            {options.map((opt) => {
                const isSelected = selected.some((s) => s.toLowerCase() === opt.toLowerCase())
                return (
                    <button
                        key={opt}
                        type="button"
                        onClick={() => onToggle(opt)}
                        className={cn(
                            'cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                            isSelected
                                ? 'bg-amber-400 text-zinc-950 font-semibold'
                                : 'border border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-white'
                        )}
                    >
                        {labelMap?.[opt] ?? opt}
                    </button>
                )
            })}
        </div>
    )
}

export function LibraryTab({
    filters,
    onUpdateFilters,
    onGoToLibraries,
    onSelectMovie,
    onSelectShow,
}: {
    filters: LibraryFilterSearch
    onUpdateFilters: (updater: (prev: LibraryFilterSearch) => LibraryFilterSearch) => void
    onGoToLibraries?: () => void
    onSelectMovie?: (movieId: number) => void
    onSelectShow?: (showId: number) => void
}) {
    const [searchTerm, setSearchTerm] = useState(filters.q || '')
    const [debouncedSearch] = useDebouncedValue(searchTerm, { wait: 350 })

    useEffect(() => {
        const trimmed = debouncedSearch.trim()
        if (trimmed !== (filters.q || '')) {
            onUpdateFilters((prev) => ({ ...prev, q: trimmed || undefined }))
        }
    }, [debouncedSearch])

    useEffect(() => {
        if ((filters.q || '') !== searchTerm) {
            setSearchTerm(filters.q || '')
        }
    }, [filters.q])

    const activeSort: GetMoviesSortKey = filters.sort || 'recently_added'

    const { data: filterOptions } = useGetMovieFilters()

    const {
        data,
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
        isLoading,
        isError,
        error,
        refetch,
    } = useGetMoviesInfinite({
        query: {
            query: filters.q || undefined,
            sort: activeSort,
            genre: filters.genre?.length ? filters.genre : undefined,
            has_chapters: filters.has_chapters,
            has_credits: filters.has_credits,
            has_subs: filters.has_subs,
            multi_audio: filters.multi_audio,
            multiple_files: filters.multiple_files,
            dolby_vision: filters.dolby_vision,
            container: filters.container?.length ? filters.container : undefined,
            resolution: filters.resolution?.length ? filters.resolution : undefined,
            hdr: filters.hdr?.length ? filters.hdr : undefined,
            video_codec: filters.video_codec?.length ? filters.video_codec : undefined,
            audio_format: filters.audio_format?.length ? filters.audio_format : undefined,
            audio_channels: filters.audio_channels?.length ? filters.audio_channels : undefined,
            audio_lang: filters.audio_lang?.length ? filters.audio_lang : undefined,
            sub_lang: filters.sub_lang?.length ? filters.sub_lang : undefined,
            watch_status: filters.watch_status,
            decade: filters.decade?.length ? filters.decade : undefined,
            min_rating: filters.min_rating,
            limit: PAGE_SIZE,
        },
    })

    const allMovies = useMemo<MovieSummary[]>(() => {
        return data?.pages.flatMap((page) => page) ?? []
    }, [data])

    const { data: showsData } = useGetShows()

    const hasMovieOnlyFilter = Boolean(
        filters.genre?.length ||
        filters.has_chapters !== undefined ||
        filters.has_credits !== undefined ||
        filters.has_subs !== undefined ||
        filters.multi_audio !== undefined ||
        filters.multiple_files !== undefined ||
        filters.dolby_vision !== undefined ||
        filters.container?.length ||
        filters.resolution?.length ||
        filters.hdr?.length ||
        filters.video_codec?.length ||
        filters.audio_format?.length ||
        filters.audio_channels?.length ||
        filters.audio_lang?.length ||
        filters.sub_lang?.length ||
        filters.watch_status
    )

    const filteredShows = useMemo<ShowSummary[]>(() => {
        if (hasMovieOnlyFilter || !showsData?.length) return []
        const q = filters.q?.trim().toLowerCase()
        const matches = showsData.filter((show) => {
            if (q && !show.name.toLowerCase().includes(q) && !(show.overview || '').toLowerCase().includes(q)) {
                return false
            }
            if (filters.min_rating !== undefined && (show.vote_average ?? 0) < filters.min_rating) {
                return false
            }
            if (filters.decade?.length) {
                const year = show.first_air_date ? new Date(show.first_air_date).getFullYear() : NaN
                const inDecade = filters.decade.some((d) => {
                    if (!Number.isFinite(year)) return false
                    if (d === 'pre_1990') return year < 1990
                    if (d === '1990s') return year >= 1990 && year < 2000
                    if (d === '2000s') return year >= 2000 && year < 2010
                    if (d === '2010s') return year >= 2010 && year < 2020
                    if (d === '2020s') return year >= 2020 && year < 2030
                    return false
                })
                if (!inDecade) return false
            }
            return true
        })

        return [...matches].sort((a, b) => {
            switch (activeSort) {
                case 'title_asc':
                    return a.name.localeCompare(b.name)
                case 'title_desc':
                    return b.name.localeCompare(a.name)
                case 'rating':
                    return (b.vote_average ?? 0) - (a.vote_average ?? 0)
                case 'recently_released':
                    return (b.first_air_date || '').localeCompare(a.first_air_date || '')
                case 'recently_added':
                default:
                    return b.id - a.id
            }
        })
    }, [showsData, hasMovieOnlyFilter, filters.q, filters.min_rating, filters.decade, activeSort])

    type ArrayFilterKey =
        | 'genre'
        | 'container'
        | 'resolution'
        | 'hdr'
        | 'video_codec'
        | 'audio_format'
        | 'audio_channels'
        | 'audio_lang'
        | 'sub_lang'
        | 'decade'

    const toggleArrayFilter = (key: ArrayFilterKey, value: string) => {
        onUpdateFilters((prev) => {
            const current = prev[key] || []
            const exists = current.some((item) => item.toLowerCase() === value.toLowerCase())
            const next = exists
                ? current.filter((item) => item.toLowerCase() !== value.toLowerCase())
                : [...current, value]
            return {
                ...prev,
                [key]: next.length > 0 ? next : undefined,
            }
        })
    }

    const activeChips = useMemo(() => {
        const chips: { key: string; label: string; onRemove: () => void }[] = []
        if (filters.q) {
            chips.push({
                key: 'q',
                label: `Search: "${filters.q}"`,
                onRemove: () => {
                    setSearchTerm('')
                    onUpdateFilters((prev) => ({ ...prev, q: undefined }))
                },
            })
        }
        const boolLabels: { key: 'has_chapters' | 'has_credits' | 'has_subs' | 'multi_audio' | 'multiple_files' | 'dolby_vision'; yes: string; no: string }[] = [
            { key: 'has_chapters', yes: 'Has Chapters', no: 'No Chapters' },
            { key: 'has_credits', yes: 'Has Credits Timestamps', no: 'No Credits Timestamps' },
            { key: 'has_subs', yes: 'Has Subtitles', no: 'No Subtitles' },
            { key: 'multi_audio', yes: 'Multi-Audio', no: 'Single Audio' },
            { key: 'multiple_files', yes: 'Multiple Files', no: 'Single File' },
            { key: 'dolby_vision', yes: 'Dolby Vision', no: 'No Dolby Vision' },
        ]
        for (const item of boolLabels) {
            const v = filters[item.key]
            if (v !== undefined) {
                chips.push({
                    key: item.key,
                    label: v ? item.yes : item.no,
                    onRemove: () => onUpdateFilters((prev) => ({ ...prev, [item.key]: undefined })),
                })
            }
        }
        if (filters.watch_status) {
            chips.push({
                key: 'watch_status',
                label: `Status: ${filters.watch_status.replace('_', ' ')}`,
                onRemove: () => onUpdateFilters((prev) => ({ ...prev, watch_status: undefined })),
            })
        }
        if (filters.min_rating !== undefined) {
            chips.push({
                key: 'min_rating',
                label: `Rating: ${filters.min_rating}+`,
                onRemove: () => onUpdateFilters((prev) => ({ ...prev, min_rating: undefined })),
            })
        }
        const arrayGroups: { key: ArrayFilterKey; prefix: string; map?: Record<string, string> }[] = [
            { key: 'genre', prefix: 'Genre' },
            { key: 'resolution', prefix: 'Res' },
            { key: 'hdr', prefix: 'HDR' },
            { key: 'video_codec', prefix: 'Video' },
            { key: 'audio_format', prefix: 'Audio' },
            { key: 'audio_channels', prefix: 'Ch' },
            { key: 'audio_lang', prefix: 'Audio Lang' },
            { key: 'sub_lang', prefix: 'Sub Lang' },
            { key: 'container', prefix: 'Format' },
            { key: 'decade', prefix: 'Decade', map: DECADE_LABELS },
        ]
        for (const group of arrayGroups) {
            for (const val of filters[group.key] || []) {
                chips.push({
                    key: `${group.key}-${val}`,
                    label: `${group.prefix}: ${group.map?.[val] ?? val}`,
                    onRemove: () => toggleArrayFilter(group.key, val),
                })
            }
        }
        return chips
    }, [filters])

    const resetAllFilters = () => {
        setSearchTerm('')
        onUpdateFilters(() => ({}))
    }

    const emptyState = (
        <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/60 text-zinc-500">
                <Film className="h-8 w-8" />
            </div>
            {activeChips.length > 0 ? (
                <>
                    <h2 className="mt-4 text-xl font-bold text-white">No matching titles</h2>
                    <p className="mt-1 text-sm text-zinc-400">
                        Try adjusting or clearing your active filters.
                    </p>
                    <Button variant="outline" size="sm" onClick={resetAllFilters} className="mt-4">
                        Reset all filters
                    </Button>
                </>
            ) : (
                <>
                    <h2 className="mt-4 text-xl font-bold text-white">Your Library is Empty</h2>
                    <p className="mt-1 max-w-sm text-sm text-zinc-400">
                        Add local library media folders to start scanning titles.
                    </p>
                    {onGoToLibraries && (
                        <Button
                            size="sm"
                            onClick={onGoToLibraries}
                            className="mt-5 inline-flex items-center gap-1.5"
                        >
                            <PlusCircle className="h-4 w-4" />
                            Configure Libraries
                        </Button>
                    )}
                </>
            )}
        </div>
    )

    return (
        <div className="flex h-full flex-col gap-6 overflow-hidden lg:flex-row">
            {/* Persistent Left Filters Sidebar */}
            <aside className="w-full max-h-72 shrink-0 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-4 lg:h-full lg:max-h-full lg:w-72 flex flex-col">
                <MaoScrollArea className="min-h-0 flex-1" contentClassName="space-y-4 pr-1">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <Filter className="h-4 w-4 text-amber-400" />
                        <h2 className="text-sm font-bold text-white">Filters</h2>
                        {activeChips.length > 0 && (
                            <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-zinc-950">
                                {activeChips.length}
                            </span>
                        )}
                    </div>
                    {activeChips.length > 0 && (
                        <button
                            type="button"
                            onClick={resetAllFilters}
                            className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-amber-400 hover:underline"
                        >
                            <RotateCcw className="h-3 w-3" />
                            Reset
                        </button>
                    )}
                </div>

                <FilterSection title="Watch Status">
                    <div className="grid grid-cols-2 gap-1.5">
                        {([
                            { label: 'Any', val: undefined },
                            { label: 'Unwatched', val: 'unwatched' },
                            { label: 'In Progress', val: 'in_progress' },
                            { label: 'Watched', val: 'watched' },
                        ] as { label: string; val: GetMoviesWatchStatusKey | undefined }[]).map((opt) => (
                            <button
                                key={opt.label}
                                type="button"
                                onClick={() => onUpdateFilters((prev) => ({ ...prev, watch_status: opt.val }))}
                                className={cn(
                                    'cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                                    filters.watch_status === opt.val
                                        ? 'bg-amber-400 text-zinc-950 font-semibold'
                                        : 'border border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-white'
                                )}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                </FilterSection>

                <FilterSection title="Media Structure">
                    <div className="space-y-2.5">
                        <TriStateControl
                            label="Chapters"
                            value={filters.has_chapters}
                            onChange={(v) => onUpdateFilters((prev) => ({ ...prev, has_chapters: v }))}
                        />
                        <TriStateControl
                            label="Credits Timestamps"
                            value={filters.has_credits}
                            onChange={(v) => onUpdateFilters((prev) => ({ ...prev, has_credits: v }))}
                        />
                        <TriStateControl
                            label="Subtitles"
                            value={filters.has_subs}
                            onChange={(v) => onUpdateFilters((prev) => ({ ...prev, has_subs: v }))}
                        />
                        <TriStateControl
                            label="Multi-Audio"
                            value={filters.multi_audio}
                            onChange={(v) => onUpdateFilters((prev) => ({ ...prev, multi_audio: v }))}
                        />
                        <TriStateControl
                            label="Multiple Files"
                            value={filters.multiple_files}
                            onChange={(v) => onUpdateFilters((prev) => ({ ...prev, multiple_files: v }))}
                        />
                        <TriStateControl
                            label="Dolby Vision"
                            value={filters.dolby_vision}
                            onChange={(v) => onUpdateFilters((prev) => ({ ...prev, dolby_vision: v }))}
                        />
                    </div>
                </FilterSection>

                {filterOptions && filterOptions.containers.length > 0 && (
                    <FilterSection title="Container">
                        <MultiPillGroup
                            options={filterOptions.containers}
                            selected={filters.container || []}
                            onToggle={(v) => toggleArrayFilter('container', v)}
                        />
                    </FilterSection>
                )}

                {filterOptions && filterOptions.resolutions.length > 0 && (
                    <FilterSection title="Resolution">
                        <MultiPillGroup
                            options={filterOptions.resolutions}
                            selected={filters.resolution || []}
                            onToggle={(v) => toggleArrayFilter('resolution', v)}
                        />
                    </FilterSection>
                )}

                {filterOptions && filterOptions.hdr_formats.length > 0 && (
                    <FilterSection title="HDR Format">
                        <MultiPillGroup
                            options={filterOptions.hdr_formats}
                            selected={filters.hdr || []}
                            onToggle={(v) => toggleArrayFilter('hdr', v)}
                        />
                    </FilterSection>
                )}

                {filterOptions && filterOptions.video_codecs.length > 0 && (
                    <FilterSection title="Video Codec">
                        <MultiPillGroup
                            options={filterOptions.video_codecs}
                            selected={filters.video_codec || []}
                            onToggle={(v) => toggleArrayFilter('video_codec', v)}
                        />
                    </FilterSection>
                )}

                {filterOptions && filterOptions.audio_formats.length > 0 && (
                    <FilterSection title="Audio Format">
                        <MultiPillGroup
                            options={filterOptions.audio_formats}
                            selected={filters.audio_format || []}
                            onToggle={(v) => toggleArrayFilter('audio_format', v)}
                        />
                    </FilterSection>
                )}

                {filterOptions && filterOptions.audio_channels.length > 0 && (
                    <FilterSection title="Audio Channels">
                        <MultiPillGroup
                            options={filterOptions.audio_channels}
                            selected={filters.audio_channels || []}
                            onToggle={(v) => toggleArrayFilter('audio_channels', v)}
                        />
                    </FilterSection>
                )}

                {filterOptions && filterOptions.audio_languages.length > 0 && (
                    <FilterSection title="Audio Language">
                        <MultiPillGroup
                            options={filterOptions.audio_languages}
                            selected={filters.audio_lang || []}
                            onToggle={(v) => toggleArrayFilter('audio_lang', v)}
                        />
                    </FilterSection>
                )}

                {filterOptions && filterOptions.subtitle_languages.length > 0 && (
                    <FilterSection title="Subtitle Language">
                        <MultiPillGroup
                            options={filterOptions.subtitle_languages}
                            selected={filters.sub_lang || []}
                            onToggle={(v) => toggleArrayFilter('sub_lang', v)}
                        />
                    </FilterSection>
                )}

                {filterOptions && filterOptions.genres.length > 0 && (
                    <FilterSection title="Genres">
                        <MultiPillGroup
                            options={filterOptions.genres}
                            selected={filters.genre || []}
                            onToggle={(v) => toggleArrayFilter('genre', v)}
                        />
                    </FilterSection>
                )}

                {filterOptions && filterOptions.decades.length > 0 && (
                    <FilterSection title="Release Decade">
                        <MultiPillGroup
                            options={filterOptions.decades}
                            selected={filters.decade || []}
                            onToggle={(v) => toggleArrayFilter('decade', v)}
                            labelMap={DECADE_LABELS}
                        />
                    </FilterSection>
                )}

                <FilterSection title="Minimum Rating">
                    <div className="flex flex-wrap gap-1.5">
                        {([
                            { label: 'Any', val: undefined },
                            { label: '7+', val: 7 },
                            { label: '8+', val: 8 },
                            { label: '9+', val: 9 },
                        ] as { label: string; val: number | undefined }[]).map((opt) => (
                            <button
                                key={opt.label}
                                type="button"
                                onClick={() => onUpdateFilters((prev) => ({ ...prev, min_rating: opt.val }))}
                                className={cn(
                                    'cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                                    filters.min_rating === opt.val
                                        ? 'bg-amber-400 text-zinc-950 font-semibold'
                                        : 'border border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-white'
                                )}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                </FilterSection>
                </MaoScrollArea>
            </aside>

            {/* Main Content: Search, Sort, Active Chips, and TitleGrid */}
            <div className="grid grid-rows-[auto_1fr] min-h-0 min-w-0 flex-1 gap-4 overflow-hidden">
                <div className='flex flex-col gap-4'>
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
                        <div className="relative min-w-44 flex-1 sm:max-w-xs">
                            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                            <Input
                                type="text"
                                placeholder="Filter titles..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="h-9 w-full rounded-lg border-zinc-800 bg-zinc-900/80 pl-9 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400/60 focus:ring-1 focus:ring-amber-400/50"
                            />
                            {searchTerm && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchTerm('')
                                        onUpdateFilters((prev) => ({ ...prev, q: undefined }))
                                    }}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-zinc-400 hover:text-white"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>

                        <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 text-xs">
                            <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                            <span className="hidden text-zinc-400 sm:inline">Sort:</span>
                            <select
                                value={activeSort}
                                onChange={(e) => {
                                    const nextSort = e.target.value as GetMoviesSortKey
                                    onUpdateFilters((prev) => ({
                                        ...prev,
                                        sort: nextSort === 'recently_added' ? undefined : nextSort,
                                    }))
                                }}
                                className="cursor-pointer bg-transparent font-medium text-zinc-200 outline-none hover:text-white"
                            >
                                <option value="recently_added" className="bg-zinc-900 text-white">Recently Added</option>
                                <option value="recently_released" className="bg-zinc-900 text-white">Recently Released</option>
                                <option value="rating" className="bg-zinc-900 text-white">Top Rated</option>
                                <option value="title_asc" className="bg-zinc-900 text-white">Title (A–Z)</option>
                                <option value="title_desc" className="bg-zinc-900 text-white">Title (Z–A)</option>
                            </select>
                        </div>
                    </div>

                    {activeChips.length > 0 && (
                        <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-zinc-400">
                            <span>Active:</span>
                            {activeChips.map((chip) => (
                                <span
                                    key={chip.key}
                                    className="inline-flex items-center gap-1 rounded-md border border-amber-400/20 bg-amber-400/10 px-2 py-0.5 text-amber-300"
                                >
                                    {chip.label}
                                    <button
                                        type="button"
                                        onClick={chip.onRemove}
                                        className="ml-0.5 cursor-pointer font-bold hover:text-white"
                                    >
                                        ×
                                    </button>
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                <MaoScrollArea className="min-h-0 h-full" contentClassName="p-3 space-y-8">
                    {filteredShows.length > 0 && (
                        <section className="@container space-y-4">
                            <div className="flex items-center gap-2">
                                <Tv className="h-4 w-4 text-amber-400" />
                                <h2 className="text-sm font-bold text-white">TV Shows</h2>
                                <span className="text-xs text-zinc-400 tabular-nums">({filteredShows.length})</span>
                            </div>
                            <div className="grid grid-cols-2 gap-6 @lg:grid-cols-3 @2xl:grid-cols-4 @2xl:gap-8 @4xl:grid-cols-5 @5xl:grid-cols-6">
                                {filteredShows.map((show) => {
                                    const posterUrl = getCachedImageUrl(
                                        show.images?.poster_thumb_url || show.images?.poster_url
                                    )
                                    const year = show.first_air_date
                                        ? new Date(show.first_air_date).getFullYear()
                                        : null
                                    return (
                                        <button
                                            key={show.id}
                                            type="button"
                                            onClick={() => onSelectShow?.(show.id)}
                                            className="group grid cursor-pointer grid-cols-1 grid-rows-[1fr_auto] gap-1 text-left focus:outline-none"
                                        >
                                            <div className="relative aspect-2/3 w-full overflow-clip rounded-3xl bg-zinc-900/70 group-hover:border-4 group-hover:border-white group-focus-visible:border-4 group-focus-visible:border-white">
                                                {posterUrl ? (
                                                    <img
                                                        src={posterUrl}
                                                        alt={show.name}
                                                        decoding="async"
                                                        fetchPriority="low"
                                                        className="h-full w-full object-cover"
                                                    />
                                                ) : (
                                                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                                                        <Tv className="h-8 w-8" />
                                                    </div>
                                                )}
                                                <span className="absolute top-2.5 left-2.5 rounded-md border border-white/15 bg-black/75 px-2 py-0.5 text-xs font-semibold text-amber-300 backdrop-blur-sm">
                                                    TV
                                                </span>
                                            </div>
                                            <div className="min-w-0 px-0.5">
                                                <p className="truncate text-sm font-medium text-white">
                                                    {show.name}
                                                </p>
                                                {year && Number.isFinite(year) && (
                                                    <p className="text-xs text-zinc-400 tabular-nums">{year}</p>
                                                )}
                                            </div>
                                        </button>
                                    )
                                })}
                            </div>
                        </section>
                    )}

                    <TitleGrid
                        movies={allMovies}
                        from="library"
                        linkTo="."
                        onSelectMovie={(movie) => onSelectMovie?.(movie.id)}
                        isLoading={isLoading}
                        isError={isError}
                        error={error}
                        onRetry={refetch}
                        hasNextPage={hasNextPage}
                        isFetchingNextPage={isFetchingNextPage}
                        onLoadMore={fetchNextPage}
                        emptyState={filteredShows.length > 0 ? <></> : emptyState}
                        endLabel="End of library"
                    />
                </MaoScrollArea>
            </div>
        </div>
    )
}
