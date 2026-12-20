import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Heart, ThumbsDown, ThumbsUp } from 'lucide-react'
import { cn } from 'cn'
import { FocusingButton } from '#components/focus-btn'
import { useSetMovieReaction } from '../../api/generated/hooks/useSetMovieReaction'
import { useDeleteMovieReaction } from '../../api/generated/hooks/useDeleteMovieReaction'
import { getMovieByIdQueryKey } from '../../api/generated/hooks/useGetMovieById'
import { getRecommendedMoviesQueryKey } from '../../api/generated/hooks/useGetRecommendedMovies'
import { getSimilarMoviesQueryKey } from '../../api/generated/hooks/useGetSimilarMovies'
import type { MovieReactionKey } from '../../api/generated/types/MovieReaction'

export interface MovieReactionPickerProps {
    movieId: number
    value?: MovieReactionKey | null
    onChange?: (reaction: MovieReactionKey | null) => void
    focusKeyPrefix?: string
    focusInitialOnMount?: boolean
    compact?: boolean
    onInteract?: () => void
    className?: string
}

const REACTION_OPTIONS: Array<{
    value: MovieReactionKey
    label: string
    Icon: typeof ThumbsUp
    activeClass: string
}> = [
    {
        value: 'dislike',
        label: 'Dislike',
        Icon: ThumbsDown,
        activeClass: 'bg-rose-500/25 border-rose-400 text-rose-200 hover:bg-rose-500/35',
    },
    {
        value: 'like',
        label: 'Like',
        Icon: ThumbsUp,
        activeClass: 'bg-emerald-500/25 border-emerald-400 text-emerald-200 hover:bg-emerald-500/35',
    },
    {
        value: 'love',
        label: 'Love',
        Icon: Heart,
        activeClass: 'bg-pink-500/25 border-pink-400 text-pink-200 hover:bg-pink-500/35',
    },
]

export function MovieReactionPicker({
    movieId,
    value = null,
    onChange,
    focusKeyPrefix = 'MOVIE_REACTION',
    focusInitialOnMount = false,
    compact = false,
    onInteract,
    className,
}: MovieReactionPickerProps) {
    const queryClient = useQueryClient()
    const [selected, setSelected] = useState<MovieReactionKey | null>(value ?? null)

    useEffect(() => {
        setSelected(value ?? null)
    }, [value])

    const setReactionMutation = useSetMovieReaction()
    const deleteReactionMutation = useDeleteMovieReaction()
    const isPending = setReactionMutation.isPending || deleteReactionMutation.isPending

    const invalidateRelated = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: getMovieByIdQueryKey({ path: { id: movieId } }) })
        queryClient.invalidateQueries({ queryKey: getRecommendedMoviesQueryKey() })
        queryClient.invalidateQueries({ queryKey: getSimilarMoviesQueryKey({ path: { id: movieId } }) })
    }, [queryClient, movieId])

    const handleSelect = useCallback(
        (reaction: MovieReactionKey) => {
            onInteract?.()
            if (isPending) return

            const prev = selected
            const next: MovieReactionKey | null = prev === reaction ? null : reaction
            setSelected(next)
            onChange?.(next)

            if (next === null) {
                deleteReactionMutation.mutate(
                    { path: { id: movieId } },
                    {
                        onSuccess: () => invalidateRelated(),
                        onError: () => {
                            setSelected(prev)
                            onChange?.(prev)
                        },
                    }
                )
            } else {
                setReactionMutation.mutate(
                    { path: { id: movieId }, body: { reaction: next } },
                    {
                        onSuccess: () => invalidateRelated(),
                        onError: () => {
                            setSelected(prev)
                            onChange?.(prev)
                        },
                    }
                )
            }
        },
        [deleteReactionMutation, invalidateRelated, isPending, movieId, onChange, onInteract, selected, setReactionMutation]
    )

    const initialFocusValue = selected ?? 'like'

    return (
        <div className={cn('flex items-center gap-2.5', className)}>
            {REACTION_OPTIONS.map(({ value: optValue, label, Icon, activeClass }) => {
                const isActive = selected === optValue
                return (
                    <FocusingButton
                        key={optValue}
                        focusKey={`${focusKeyPrefix}_${optValue.toUpperCase()}`}
                        focusOnMount={focusInitialOnMount && optValue === initialFocusValue}
                        variant="outline"
                        size={compact ? 'default' : 'lg'}
                        onFocus={() => onInteract?.()}
                        onClick={() => handleSelect(optValue)}
                        aria-pressed={isActive}
                        className={cn(
                            'gap-2 border-white/20 bg-white/5 text-white/85 transition-colors hover:bg-white/15 hover:text-white',
                            compact ? 'h-10 px-3 text-sm' : 'h-12 px-5 text-base font-medium',
                            isActive && activeClass
                        )}
                    >
                        <Icon className={cn(compact ? 'size-4' : 'size-5', isActive && 'fill-current')} />
                        <span>{label}</span>
                    </FocusingButton>
                )
            })}
        </div>
    )
}
