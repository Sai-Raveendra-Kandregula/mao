import { SpatialFocusGroupContext } from '#lib/spatial-navigation'
import { createFileRoute, Outlet, useChildMatches } from '@tanstack/react-router'
import { CollectionPreview } from '../-collection'
import { FocusDrilldownContext } from '#components/focus-drill-down-context'
import { useState } from 'react'

export const Route = createFileRoute('/_home/all-collections/collection-{$id}')({
  component: RouteComponent,
  loader: ({ params: { id } }) => {
    const id_num = Number(id)
    return {
      id: Number.isNaN(id_num) ? 0 : id_num
    }
  }
})

function RouteComponent() {
  const [preNavigationFocusKey, setPreNavigationFocusKey] = useState<string | null>(null)

  const navigate = Route.useNavigate();
  const { id } = Route.useLoaderData()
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
    <FocusDrilldownContext.Provider value={{
      preNavigationFocusKey, setPreNavigationFocusKey
    }}>

      <SpatialFocusGroupContext.Provider key="collection-overlay" value={{ focusable: !topChild }}>
        <CollectionPreview id={id} hasTitleOpen={Boolean(topChild)} onTitleSelect={(m) => {
          navigate({
            to: "./title-{$id}",
            params: {
              id: `${m.id}`
            }
          })
        }} />
      </SpatialFocusGroupContext.Provider>
    </FocusDrilldownContext.Provider>

    <Outlet />
  </>
}