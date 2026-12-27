import { createFileRoute } from '@tanstack/react-router'
import { GenrePreview } from './-genre'
import { useRouteFocusMemory } from '#lib/focus-memory'

export const Route = createFileRoute('/_home/genre-{$genre_name}')({
  component: RouteComponent,
  loader: ({ params: { genre_name } }) => ({ genre_name }),
})

function RouteComponent() {
  const { genre_name } = Route.useLoaderData()

  const { isRestored } = useRouteFocusMemory({
    routeKey: `/genre-${genre_name}`,
  })

  return (
    <div className={`transition-opacity duration-200 ${isRestored ? 'opacity-100' : 'opacity-0'}`}>
      <GenrePreview genre_name={genre_name} hasTitleOpen={false} />
    </div>
  )
}
