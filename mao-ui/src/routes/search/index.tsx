import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Delete, Film, Search as SearchIcon, Space, Sparkles, X } from 'lucide-react'
import { cn } from 'cn'
import z from 'zod'
import { MaoScrollArea, useMaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { TitleGrid } from '#components/mao/title-grid'
import { Button } from '#components/ui/button'
import { useIsWebOS } from '#lib/platform'
import { useDocumentTitle } from '#hooks/use-document-title'
import {
    FocusContext,
    doesFocusableExist,
    setFocus,
    useFocusable,
} from '#lib/spatial-navigation'
import { useSearchMovies } from '../../api/generated/hooks/useSearchMovies'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'
import type { SearchResultItem } from '../../api/generated/types/SearchResultItem'

const SEARCH_FOCUS_STORAGE_KEY = 'mao_search_focus'

const searchParamsSchema = z.object({
    q: z.string().optional(),
})

export const Route = createFileRoute('/search/')({
    component: SearchPage,
    validateSearch: searchParamsSchema,
})

const KEYBOARD_ROWS: string[][] = [
    ['A', 'B', 'C', 'D', 'E', 'F'],
    ['G', 'H', 'I', 'J', 'K', 'L'],
    ['M', 'N', 'O', 'P', 'Q', 'R'],
    ['S', 'T', 'U', 'V', 'W', 'X'],
    ['Y', 'Z', '1', '2', '3', '4'],
    ['5', '6', '7', '8', '9', '0'],
]

function TvKeyButton({
    label,
    focusKey,
    onPress,
    onArrowPress,
    className,
    children,
}: {
    label: string
    focusKey: string
    onPress: () => void
    onArrowPress?: (direction: string) => boolean
    className?: string
    children?: React.ReactNode
}) {
    const { ref, focused } = useFocusable({
        focusKey,
        onEnterPress: () => {
            onPress()
        },
        onArrowPress,
    })

    return (
        <button
            ref={ref}
            type="button"
            tabIndex={-1}
            onClick={onPress}
            aria-label={label}
            className={cn(
                'flex h-10 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-sm font-semibold text-zinc-100 select-none',
                'hover:border-zinc-600 hover:bg-zinc-800',
                focused && 'scale-105 border-white bg-white text-black ring-2 ring-white',
                className
            )}
        >
            {children ?? label}
        </button>
    )
}

function SuggestionButton({
    text,
    index,
    total,
    isTV,
    hasResults,
    onSelect,
}: {
    text: string
    index: number
    total: number
    isTV: boolean
    hasResults: boolean
    onSelect: (value: string) => void
}) {
    const { ref, focused } = useFocusable({
        focusKey: `SEARCH_SUGGESTION_${index}`,
        onEnterPress: () => {
            onSelect(text)
        },
        onArrowPress: (direction) => {
            if (direction === 'up' && index === 0) {
                if (isTV) {
                    setFocus('SEARCH_KEY_SPACE')
                } else {
                    setFocus('SEARCH_INPUT')
                }
                return false
            }
            if (direction === 'down' && index === total - 1) {
                return false
            }
            if (direction === 'right') {
                if (hasResults && doesFocusableExist('SEARCH_RESULTS')) {
                    setFocus('SEARCH_RESULTS')
                }
                return false
            }
            if (direction === 'left') {
                return false
            }
            return true
        },
    })

    const maoScroll = useMaoScrollArea()

    useEffect(() => {
        if (!focused || !ref.current) return
        if (maoScroll) {
            maoScroll.scrollToElement(ref.current, { block: 'nearest' })
        } else {
            ref.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }
    }, [focused, ref, maoScroll])

    return (
        <button
            ref={ref}
            type="button"
            tabIndex={0}
            onClick={() => onSelect(text)}
            className={cn(
                'flex w-full items-center gap-2.5 rounded-xl border border-transparent px-3 py-2 text-left text-sm text-zinc-300 transition-colors cursor-pointer',
                'hover:bg-zinc-800/80 hover:text-white',
                focused && 'border-white bg-white text-black font-semibold ring-2 ring-white'
            )}
        >
            <SearchIcon className={cn('h-3.5 w-3.5 shrink-0', focused ? 'text-black' : 'text-zinc-500')} />
            <span className="truncate">{text}</span>
        </button>
    )
}

function SearchPage() {
    const isTV = useIsWebOS()
    const navigate = useNavigate({ from: '/search/' })
    const { q: urlQuery } = Route.useSearch()

    const [queryText, setQueryText] = useState(() => urlQuery ?? '')
    const [debouncedQuery, setDebouncedQuery] = useState(() => (urlQuery ?? '').trim())
    useDocumentTitle(debouncedQuery ? `Search: ${debouncedQuery}` : 'Search')
    const inputElRef = useRef<HTMLInputElement | null>(null)
    const hasRestoredFocusRef = useRef(false)

    useEffect(() => {
        const timer = setTimeout(() => {
            const trimmed = queryText.trim()
            setDebouncedQuery(trimmed)
            void navigate({
                to: '/search',
                search: trimmed ? { q: trimmed } : {},
                replace: true,
            })
        }, 200)
        return () => clearTimeout(timer)
    }, [queryText, navigate])

    const { data, isFetching, isError, error, refetch } = useSearchMovies(
        {
            query: {
                q: debouncedQuery || undefined,
                limit: 50,
            },
        },
        {
            query: {
                staleTime: 0,
                placeholderData: (prev) => prev,
            },
        }
    )

type SearchMovieSummary = MovieSummary & { _itemType: SearchResultItem['item_type'] }

function toSearchMovieSummary(entry: SearchResultItem): SearchMovieSummary {
    if (entry.item_type === 'show') {
        const show = entry.item as {
            id: number
            name: string
            overview?: string
            first_air_date?: string
            vote_average?: number
            images?: MovieSummary['images']
        }
        return {
            id: show.id,
            title: show.name,
            overview: show.overview,
            release_date: show.first_air_date,
            vote_average: show.vote_average,
            images: show.images,
            _itemType: 'show',
        }
    }
    return {
        ...(entry.item as MovieSummary),
        _itemType: 'movie',
    }
}

    const rawResults = data?.results ?? []
    const results = useMemo(() => rawResults.map(toSearchMovieSummary), [rawResults])
    const suggestions = useMemo(() => (data?.suggestions ?? []).slice(0, 25), [data?.suggestions])
    const hasResults = results.length > 0
    const firstResultFocusKey = results.length > 0 ? `MOVIE_SEARCH_${results[0].id}` : undefined

    const { ref: pageRef, focusKey: pageFocusKey } = useFocusable({
        focusKey: 'SEARCH_PAGE',
        trackChildren: true,
    })

    const { ref: resultsRef, focusKey: resultsFocusKey } = useFocusable({
        focusKey: 'SEARCH_RESULTS',
        focusable: false,
        preferredChildFocusKey: firstResultFocusKey,
        saveLastFocusedChild: true,
        trackChildren: true,
    })

    const focusResults = useCallback(() => {
        if (firstResultFocusKey && doesFocusableExist(firstResultFocusKey)) {
            setFocus(firstResultFocusKey)
            return true
        }
        if (hasResults && doesFocusableExist('SEARCH_RESULTS')) {
            setFocus('SEARCH_RESULTS')
            return true
        }
        return false
    }, [firstResultFocusKey, hasResults])

    const { ref: inputFocusRef, focused: inputFocused } = useFocusable({
        focusKey: 'SEARCH_INPUT',
        focusable: !isTV,
        onFocus: () => {
            if (!isTV) {
                inputElRef.current?.focus()
            }
        },
        onArrowPress: (direction) => {
            if (direction === 'up') {
                setFocus('NAV_HEADER')
                return false
            }
            if (direction === 'down') {
                if (suggestions.length > 0 && doesFocusableExist('SEARCH_SUGGESTION_0')) {
                    setFocus('SEARCH_SUGGESTION_0')
                } else if (hasResults && doesFocusableExist('SEARCH_RESULTS')) {
                    setFocus('SEARCH_RESULTS')
                }
                return false
            }
            if (direction === 'right') {
                const el = inputElRef.current
                const atEnd = !el || (el.selectionStart === el.value.length && el.selectionEnd === el.value.length)
                if (atEnd && focusResults()) {
                    return false
                }
            }
            return true
        },
    })

    useEffect(() => {
        if (hasRestoredFocusRef.current) return
        if (debouncedQuery && isFetching) return

        const timer = setTimeout(() => {
            if (hasRestoredFocusRef.current) return
            const savedFocus =
                typeof window !== 'undefined' ? window.sessionStorage.getItem(SEARCH_FOCUS_STORAGE_KEY) : null

            if (savedFocus && doesFocusableExist(savedFocus)) {
                hasRestoredFocusRef.current = true
                window.sessionStorage.removeItem(SEARCH_FOCUS_STORAGE_KEY)
                void setFocus(savedFocus)
                return
            }

            if (savedFocus && debouncedQuery && results.length === 0) {
                return
            }

            hasRestoredFocusRef.current = true
            if (typeof window !== 'undefined') {
                window.sessionStorage.removeItem(SEARCH_FOCUS_STORAGE_KEY)
            }
            if (isTV) {
                void setFocus('SEARCH_KEY_A')
            } else {
                void setFocus('SEARCH_INPUT')
                inputElRef.current?.focus()
            }
        }, 80)

        return () => clearTimeout(timer)
    }, [isTV, isFetching, debouncedQuery, results.length])

    const appendChar = useCallback((char: string) => {
        setQueryText((prev) => prev + char)
    }, [])

    const handleBackspace = useCallback(() => {
        setQueryText((prev) => prev.slice(0, -1))
    }, [])

    const handleSelectSuggestion = useCallback((value: string) => {
        setQueryText(value)
    }, [])

    const emptyState = useMemo(() => {
        if (!debouncedQuery) {
            return (
                <div className="flex flex-col items-center justify-center py-28 text-center">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/60 text-zinc-400">
                        <SearchIcon className="h-7 w-7" />
                    </div>
                    <h2 className="mt-4 text-xl font-bold text-white">Start typing to search</h2>
                    <p className="mt-2 max-w-md text-sm text-zinc-400">
                        Search by title, genre, language, tags, cast, video quality, or audio codec.
                    </p>
                </div>
            )
        }
        return (
            <div className="flex flex-col items-center justify-center py-28 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/60 text-zinc-500">
                    <Film className="h-8 w-8" />
                </div>
                <h2 className="mt-4 text-xl font-bold text-white">Nothing matched your search</h2>
                <p className="mt-2 max-w-md text-sm text-zinc-400">
                    No titles matched &ldquo;{debouncedQuery}&rdquo;. Try another title, genre, actor, tag, quality, or codec.
                </p>
            </div>
        )
    }, [debouncedQuery])

    return (
        <FocusContext.Provider value={pageFocusKey}>
            <div
                ref={pageRef}
                className="flex h-[calc(100vh-6rem)] w-full flex-col gap-6 p-8 lg:flex-row lg:px-14 overflow-hidden"
            >
                {/* Left Sidebar: Input Box, TV On-Screen Keyboard, and Suggestions/Recommendations */}
                <aside className="flex w-full shrink-0 flex-col gap-4 lg:w-88 xl:w-96 min-h-0">
                    {/* Search Input Box (non-focusable display on TV) */}
                    {isTV ? (
                        <div
                            aria-readonly="true"
                            className="flex h-12 w-full items-center gap-3 rounded-xl border border-zinc-700/80 bg-zinc-900/90 px-3.5 text-sm text-white select-none"
                        >
                            <SearchIcon className="size-5 shrink-0 text-zinc-400" />
                            <span className={cn('truncate', !queryText && 'text-zinc-500')}>
                                {queryText || 'Use the keyboard below to search...'}
                            </span>
                        </div>
                    ) : (
                        <div
                            ref={inputFocusRef}
                            className={cn(
                                'flex h-12 w-full items-center gap-2.5 rounded-xl border border-zinc-700/80 bg-zinc-900/90 px-3.5 transition-colors',
                                inputFocused && 'border-white ring-2 ring-white/40'
                            )}
                        >
                            <SearchIcon className="size-5 shrink-0 text-zinc-400" />
                            <input
                                ref={inputElRef}
                                type="text"
                                value={queryText}
                                onChange={(e) => setQueryText(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'ArrowRight') {
                                        const el = e.currentTarget
                                        const atEnd =
                                            el.selectionStart === el.value.length &&
                                            el.selectionEnd === el.value.length
                                        if (atEnd && focusResults()) {
                                            e.preventDefault()
                                            e.stopPropagation()
                                        }
                                    }
                                }}
                                placeholder="Search title, genre, language, tag, cast..."
                                className="h-full w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                            />
                            {queryText.length > 0 && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    onClick={() => {
                                        setQueryText('')
                                        inputElRef.current?.focus()
                                    }}
                                    aria-label="Clear search"
                                    className="text-zinc-400 hover:text-white"
                                >
                                    <X className="size-4" />
                                </Button>
                            )}
                        </div>
                    )}

                    {/* TV-only On-Display Keyboard */}
                    {isTV && (
                        <div className="grid grid-cols-6 gap-1.5 rounded-2xl border border-zinc-800/80 bg-zinc-950/80 p-2.5">
                            {KEYBOARD_ROWS.map((row, rowIdx) =>
                                row.map((keyLabel, colIdx) => {
                                    const isTopRow = rowIdx === 0
                                    const isLeftEdge = colIdx === 0
                                    const isRightEdge = colIdx === row.length - 1
                                    return (
                                        <TvKeyButton
                                            key={keyLabel}
                                            label={keyLabel}
                                            focusKey={`SEARCH_KEY_${keyLabel}`}
                                            onPress={() => appendChar(keyLabel.toLowerCase())}
                                            onArrowPress={(direction) => {
                                                if (direction === 'up' && isTopRow) {
                                                    setFocus('NAV_HEADER')
                                                    return false
                                                }
                                                if (direction === 'down' && rowIdx === KEYBOARD_ROWS.length - 1) {
                                                    setFocus(colIdx < 4 ? 'SEARCH_KEY_SPACE' : 'SEARCH_KEY_BACKSPACE')
                                                    return false
                                                }
                                                if (direction === 'left' && isLeftEdge) {
                                                    return false
                                                }
                                                if (direction === 'right' && isRightEdge) {
                                                    if (hasResults && doesFocusableExist('SEARCH_RESULTS')) {
                                                        setFocus('SEARCH_RESULTS')
                                                    }
                                                    return false
                                                }
                                                return true
                                            }}
                                        />
                                    )
                                })
                            )}
                            <TvKeyButton
                                label="Space"
                                focusKey="SEARCH_KEY_SPACE"
                                onPress={() => appendChar(' ')}
                                className="col-span-4 gap-1.5"
                                onArrowPress={(direction) => {
                                    if (direction === 'left') return false
                                    if (direction === 'up') {
                                        setFocus('SEARCH_KEY_5')
                                        return false
                                    }
                                    if (direction === 'right') {
                                        setFocus('SEARCH_KEY_BACKSPACE')
                                        return false
                                    }
                                    if (direction === 'down') {
                                        if (suggestions.length > 0 && doesFocusableExist('SEARCH_SUGGESTION_0')) {
                                            setFocus('SEARCH_SUGGESTION_0')
                                        } else if (hasResults && doesFocusableExist('SEARCH_RESULTS')) {
                                            setFocus('SEARCH_RESULTS')
                                        }
                                        return false
                                    }
                                    return true
                                }}
                            >
                                <Space className="h-4 w-4" />
                                <span>Space</span>
                            </TvKeyButton>
                            <TvKeyButton
                                label="Backspace"
                                focusKey="SEARCH_KEY_BACKSPACE"
                                onPress={handleBackspace}
                                className="col-span-2 gap-1.5"
                                onArrowPress={(direction) => {
                                    if (direction === 'up') {
                                        setFocus('SEARCH_KEY_9')
                                        return false
                                    }
                                    if (direction === 'left') {
                                        setFocus('SEARCH_KEY_SPACE')
                                        return false
                                    }
                                    if (direction === 'right') {
                                        if (hasResults && doesFocusableExist('SEARCH_RESULTS')) {
                                            setFocus('SEARCH_RESULTS')
                                        }
                                        return false
                                    }
                                    if (direction === 'down') {
                                        if (suggestions.length > 0 && doesFocusableExist('SEARCH_SUGGESTION_0')) {
                                            setFocus('SEARCH_SUGGESTION_0')
                                        } else if (hasResults && doesFocusableExist('SEARCH_RESULTS')) {
                                            setFocus('SEARCH_RESULTS')
                                        }
                                        return false
                                    }
                                    return true
                                }}
                            >
                                <Delete className="h-4 w-4" />
                            </TvKeyButton>
                        </div>
                    )}

                    {/* Suggestions / Randomized Recommendations List (capped at 25) */}
                    <div className="flex min-h-0 flex-1 flex-col rounded-2xl border border-zinc-800/70 bg-zinc-950/60 p-5">
                        <div className="mb-2 flex items-center gap-2 px-1 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                            <span>{debouncedQuery ? 'Suggestions' : 'Recommended for You'}</span>
                        </div>
                        <MaoScrollArea className="min-h-0 flex-1" contentClassName="space-y-1 p-3">
                            {suggestions.length > 0 ? (
                                suggestions.map((item, idx) => (
                                    <SuggestionButton
                                        key={`${item}-${idx}`}
                                        text={item}
                                        index={idx}
                                        total={suggestions.length}
                                        isTV={isTV}
                                        hasResults={hasResults}
                                        onSelect={handleSelectSuggestion}
                                    />
                                ))
                            ) : (
                                <p className="px-2 py-4 text-xs text-zinc-500">
                                    No suggestions available yet.
                                </p>
                            )}
                        </MaoScrollArea>
                    </div>
                </aside>

                {/* Right Results Panel: TitleGrid wrapped inside MaoScrollArea */}
                <FocusContext.Provider value={resultsFocusKey}>
                    <section ref={resultsRef} className="flex min-h-0 flex-1 flex-col">
                        {debouncedQuery && !isFetching && (
                            <div className="mb-3 flex items-center justify-between px-1 text-sm text-zinc-400">
                                <span>
                                    {results.length} {results.length === 1 ? 'result' : 'results'} for{' '}
                                    <span className="font-semibold text-white">&ldquo;{debouncedQuery}&rdquo;</span>
                                </span>
                            </div>
                        )}
                        <MaoScrollArea
                            id="search-results-scroll"
                            className="h-full min-h-0 flex-1"
                            contentClassName="p-4 pb-20"
                        >
                            <TitleGrid
                                movies={results}
                                onSelectMovie={(movie) => {
                                    const entry = movie as SearchMovieSummary
                                    if (entry._itemType === 'show') {
                                        void navigate({
                                            to: '/show-{$show_id}',
                                            params: { show_id: String(entry.id) },
                                        })
                                    } else {
                                        void navigate({
                                            to: '/title-{$id}',
                                            params: { id: String(entry.id) },
                                            search: (prev) => ({ ...prev, fromTrigger: 'search' }),
                                        })
                                    }
                                }}
                                from="search"
                                linkTo="/"
                                onHoverMovie={(movie) => {
                                    if (typeof window !== 'undefined') {
                                        window.sessionStorage.setItem(
                                            SEARCH_FOCUS_STORAGE_KEY,
                                            `MOVIE_SEARCH_${movie.id}`
                                        )
                                    }
                                }}
                                isLoading={isFetching && Boolean(debouncedQuery)}
                                isError={isError}
                                error={error}
                                onRetry={refetch}
                                emptyState={emptyState}
                                endLabel="End of search results"
                            />
                        </MaoScrollArea>
                    </section>
                </FocusContext.Provider>
            </div>
        </FocusContext.Provider>
    )
}
