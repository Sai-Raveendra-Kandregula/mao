import { useFocusable, setFocus, SpatialFocusGroupContext } from "#lib/spatial-navigation"
import { getSavedHomeScroll, setSavedHomeScroll } from "#lib/scroll-memory"
import { useNavigate } from "@tanstack/react-router"
import { motion } from "motion/react"
import { useContext, useEffect, useRef } from "react"
import type { MovieSummary } from "../../api/generated/types/MovieSummary"
import { cn } from "cn"
import { useQueryClient } from "@tanstack/react-query"
import { getMovieByIdQueryOptions } from "../../api/generated/hooks/useGetMovieById"
import { markMovieItemClick } from "#components/mao/movie-item"
import { MotionLink } from "#components/motion-components"

export function HeroSpotlight({
    movie,
    backdropUrl,
}: {
    movie: MovieSummary
    backdropUrl: string
}) {
    const navigate = useNavigate()
    const queryClient = useQueryClient()
    const lastNavRef = useRef(0)

    const handleNavigate = () => {
        const now = Date.now()
        if (now - lastNavRef.current < 400) return
        lastNavRef.current = now
        const container =
            document.getElementById('home-scroll-container') ||
            document.querySelector('[data-slot="scroll-area-viewport"]') ||
            document.querySelector('main')?.parentElement
        setSavedHomeScroll(container?.scrollTop ?? 0, 'HERO_SPOTLIGHT')
        markMovieItemClick(movie.id, 'spotlight')
        navigate({ to: '.', search: { title_id: movie.id, fromTrigger: 'spotlight' } })
    }

    const { ref, focused, focusSelf } = useFocusable({
        focusKey: 'HERO_SPOTLIGHT',
        onFocus: () => {
            queryClient.query(getMovieByIdQueryOptions({ path: { id: movie.id } }))
        },
        onEnterPress: () => {
            handleNavigate()
        },
    })

    const { focusable: groupFocusable } = useContext(SpatialFocusGroupContext)

    useEffect(() => {
        if (!groupFocusable) return
        const { focusKey } = getSavedHomeScroll()
        if (focusKey && focusKey !== 'HERO_SPOTLIGHT') return
        focusSelf()
    }, [focusSelf, groupFocusable])

    useEffect(() => {
        if (focused && ref.current) {
            ref.current.scrollIntoView({
                behavior: 'smooth',
                block: 'center',
                inline: 'nearest',
            })
        }
    }, [focused, ref])

    return (
        <div
            className="w-full px-12"
        >
            <MotionLink
                layout
                layoutId={`title-spotlight-${movie.id}-wrapper`}
                ref={ref}
                id={`hero-section-${movie.id}`}
                data-hero="true"
                to="."
                search={{ title_id: movie.id, fromTrigger: 'spotlight' }}
                onClick={(e) => {
                    e.preventDefault()
                    handleNavigate()
                }}
                tabIndex={1}
                className={cn(
                    'mb-4 box-border w-full min-h-[75vh] flex flex-col justify-end p-12 relative',
                    'rounded-xl overflow-hidden transition-all duration-200 outline-none',
                    'bg-linear-to-r from-25% from-black via-50% via-black/60 to-85% to-transparent',
                    'hover:ring-4 hover:ring-white',
                    focused ? 'ring-4 ring-white' : 'ring-2 ring-muted',
                )}
            >
                <div className="absolute -z-1 right-0 top-0 bottom-0 h-full w-3/4">
                    <motion.img
                        // layout={focused}
                        // layoutId={`title-spotlight-${movie.id}-bg`}
                        key={`title-spotlight-${movie.id}-backdrop`}
                        transition={{ type: 'tween', duration: 0.6, ease: 'easeOut' }}
                        src={backdropUrl}
                        decoding="async"
                        loading="lazy"
                        className=" h-full w-full object-cover object-top"
                    />
                </div>

                {movie.images?.logo_url ? (
                    <motion.img
                        key={movie.title}
                        src={movie.images.logo_url}
                        alt={movie.title}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.25, ease: 'easeOut' }}
                        className="my-5 max-h-26 max-w-xs object-contain object-left drop-shadow-xl md:max-h-32 md:max-w-md"
                    />
                ) : (
                    <motion.h1
                        key={movie.title}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.25, ease: 'easeOut' }}
                        className="my-4 text-4xl font-extrabold tracking-tight drop-shadow-md md:text-5xl lg:text-6xl"
                    >
                        {movie.title}
                    </motion.h1>
                )}

                <p className="relative z-1 mt-4 line-clamp-3 max-w-2xl leading-relaxed text-zinc-300/90 text-sm md:text-base">
                    {movie.overview}
                </p>
            </MotionLink>
        </div>
    )
}