import { SpatialFocusGroupContext } from '#lib/spatial-navigation'
import { createFileRoute, Outlet, useChildMatches } from '@tanstack/react-router'
import { CollectionsAllPreview } from './-collections-all'

export const Route = createFileRoute('/_home/all-collections')({
  component: RouteComponent,
})

function RouteComponent() {
  const childRoutes = useChildMatches({
    select(matches) {
      if (matches.length > 0 && matches.at(0)?.routeId === "/_home/all-collections") {
        return matches.length > 1 ? matches.slice(1) : []
      }
      return matches
    },
  });
  const topChild = childRoutes.at(0)

  return <>
    <SpatialFocusGroupContext.Provider key="collections-all-overlay" value={{
      // focusable: !title_id && !show_id && !collection_id && !person_id ,
      focusable: !topChild,
    }}>
      <CollectionsAllPreview />
    </SpatialFocusGroupContext.Provider>
    <Outlet />
  </>
}
