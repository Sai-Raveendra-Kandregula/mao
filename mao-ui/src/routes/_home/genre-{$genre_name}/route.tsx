import { SpatialFocusGroupContext } from '#lib/spatial-navigation'
import { createFileRoute, Outlet, useChildMatches } from '@tanstack/react-router'
import { GenrePreview } from '../-genre'

export const Route = createFileRoute('/_home/genre-{$genre_name}')({
  component: RouteComponent,
})

function RouteComponent() {
  const { genre_name } = Route.useParams()

  const childMatches = useChildMatches({
    select(matches) {
      return matches.filter((m) => m.routeId !== "/_home/genre-{$genre_name}/")
    },
  })

  return <>
    <SpatialFocusGroupContext.Provider key="genre-overlay" value={{ focusable: childMatches.length === 0 }}>
      <GenrePreview genre_name={genre_name} hasTitleOpen={childMatches.length > 0} />
    </SpatialFocusGroupContext.Provider>
    <Outlet />
  </>
}
