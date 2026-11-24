import { createFileRoute, Outlet } from '@tanstack/react-router'
import { getMovieByIdQueryOptions, useGetMovieById } from '../../../../api/generated/hooks/useGetMovieById'
import { TitleContext, useTitleContext } from '../../../../context/title'
import { motion } from 'motion/react'
import { z } from 'zod'

export { useTitleContext }

const validateSearch = z.object({
  fromTrigger: z.string().optional(),
})

export const Route = createFileRoute('/library/title/$id')({
  component: RouteComponent,
  loader: async ({ params: { id }, context }) => {
    const id_num = parseInt(id, 10)
    await context.queryClient.query(getMovieByIdQueryOptions({
      'path': { id: id_num }
    }))
    return { id: id_num }
  },
  validateSearch,
})

function RouteComponent() {
  const { id } = Route.useLoaderData()
  const { fromTrigger } = Route.useSearch()

  const movieInfo = useGetMovieById(
    { path: { id } },
    {
      query: {
        retry: (count, err: any) => {
          if (err?.status === 404) return false
          return count < 2
        },
      },
    },
  )

  const backdropUrl = movieInfo.data?.images.backdrop_url
  return <div className='relative w-screen h-screen'>
    {backdropUrl && (
      <motion.div
        layout
        layoutId={`title-${fromTrigger}-${movieInfo.data?.id}-bg`}
        transition={{ type: 'spring', duration: 0.75, ease: 'easeOut' }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed top-0 left-0 -z-2 h-screen w-screen"
        style={{
          backgroundImage: `url(${backdropUrl})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center 20%',
        }}
      />
    )}
    <TitleContext.Provider value={{
      movieInfo
    }}>
      <Outlet />
    </TitleContext.Provider>
  </div>
}
