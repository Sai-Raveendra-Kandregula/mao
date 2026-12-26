import { createFileRoute, Outlet, useChildMatches } from '@tanstack/react-router'
import { SpatialFocusGroupContext } from '#lib/spatial-navigation'
import { CollectionPreview } from '../-collection'
import { useState } from 'react'
import { FocusDrilldownContext } from '#components/focus-drill-down-context'

export const Route = createFileRoute('/_home/collection-{$col_id}')({
  component: RouteComponent,
  loader: ({ params: { col_id } }) => {
    const id_num = Number(col_id)
    return {
      id: Number.isNaN(id_num) ? 0 : id_num
    }
  },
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
