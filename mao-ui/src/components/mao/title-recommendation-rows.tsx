import { memo, useEffect, useMemo, type ReactNode } from 'react'
import { Compass, Sparkles } from 'lucide-react'
import { MaoCarousel } from '#components/mao/perf-components/CSSCarousel'
import { MovieItem } from '#components/mao/movie-item'
import { SpatialNavigation } from '#lib/spatial-navigation'
import { useGetSimilarMovies } from '../../api/generated/hooks/useGetSimilarMovies'
import { useGetRecommendedMovies } from '../../api/generated/hooks/useGetRecommendedMovies'
import type { MovieSummary } from '../../api/generated/types/MovieSummary'

function TitleMovieCarouselRow({
    id,
    title,
    icon,
    movies,
    fromTrigger,
}: {
    id: string
    title: string
    icon: ReactNode
    movies: MovieSummary[]
    fromTrigger: string
}) {
    useEffect(() => {
        if (movies.length === 0) return
        const timer = window.setTimeout(() => {
            SpatialNavigation.updateAllLayouts()
        }, 50)
        return () => window.clearTimeout(timer)
    }, [movies.length])

    if (movies.length === 0) return null

    return (
        <div className="mb-12">
            <div className="mb-4 flex items-center gap-2.5 px-8 lg:px-16">
                {icon}
                <h2 className="text-2xl font-bold tracking-tight text-white">{title}</h2>
            </div>
            <MaoCarousel
                id={id}
                windowClassName="w-full mx-0 px-8 lg:px-16"
            >
                {movies.map((movie, idx) => (
                    <MovieItem key={movie.id} movie={movie} index={idx} from={fromTrigger} />
                ))}
            </MaoCarousel>
        </div>
    )
}

export const MoreLikeThisRow = memo(function MoreLikeThisRow({
    titleId,
}: {
    titleId: number
}) {
    const { data } = useGetSimilarMovies(
        { path: { id: titleId }, query: { limit: 15 } },
        { query: { enabled: titleId > 0 } }
    )

    const movies = data?.movies ?? []

    return (
        <TitleMovieCarouselRow
            id="TITLE_MORE_LIKE_THIS"
            title="More like this"
            icon={<Sparkles className="size-5 text-amber-300" />}
            movies={movies}
            fromTrigger={`title_${titleId}_similar`}
        />
    )
})

export const YouMayAlsoLikeRow = memo(function YouMayAlsoLikeRow({
    titleId,
}: {
    titleId: number
}) {
    const { data: similarData } = useGetSimilarMovies(
        { path: { id: titleId }, query: { limit: 15 } },
        { query: { enabled: titleId > 0 } }
    )
    const { data: recommendedData } = useGetRecommendedMovies(
        { query: { limit: 20 } },
        { query: { enabled: titleId > 0 } }
    )

    const movies = useMemo(() => {
        const similarIds = new Set((similarData?.movies ?? []).map((m) => m.id))
        const filtered = (recommendedData?.recommended ?? []).filter(
            (m) => m.id !== titleId && !similarIds.has(m.id)
        )
        return filtered.slice(0, 15)
    }, [recommendedData?.recommended, similarData?.movies, titleId])

    return (
        <TitleMovieCarouselRow
            id="TITLE_YOU_MAY_ALSO_LIKE"
            title="You may also like"
            icon={<Compass className="size-5 text-zinc-400" />}
            movies={movies}
            fromTrigger={`title_${titleId}_recommended`}
        />
    )
})
