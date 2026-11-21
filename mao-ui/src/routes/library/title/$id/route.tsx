import { createFileRoute, Outlet } from '@tanstack/react-router'
import { useGetMovieById } from '../../../../api/generated/hooks/useGetMovieById'
import { TitleContext, useTitleContext } from '../../../../context/title'

export { useTitleContext }

export const Route = createFileRoute('/library/title/$id')({
  component: RouteComponent,
  loader: ({ params: { id } }) => {
    return { id: parseInt(id, 10) }
  },
})

function RouteComponent() {
  const { id } = Route.useLoaderData()
  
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
        <div
          className="fixed top-0 left-0 -z-2 h-screen w-screen transition-all duration-700 ease-in-out"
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
