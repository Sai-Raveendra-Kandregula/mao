import { SpatialFocusGroupContext } from '#lib/spatial-navigation'
import { createFileRoute, Outlet, useChildMatches } from '@tanstack/react-router'
import { CollectionsAllPreview } from './-collections-all'
import { useEffect, useState } from 'react'
import { FocusDrilldownContext, restoreFocusFromDrilldown } from '#components/focus-drill-down-context'

export const Route = createFileRoute('/_home/all-collections')({
  component: RouteComponent,
})

function RouteComponent() {
  const [preNavigationFocusKey, setPreNavigationFocusKey] = useState<string | null>(null)
  const childRoutes = useChildMatches({
    select(matches) {
      if (matches.length > 0 && matches.at(0)?.routeId === "/_home/all-collections") {
        return matches.length > 1 ? matches.slice(1) : []
      }
      return matches
    },
  });
  const topChild = childRoutes.at(0)

  useEffect(() => {
    if (!topChild) {
      restoreFocusFromDrilldown({ preNavigationFocusKey, setPreNavigationFocusKey })
    }
  }, [topChild])

  return <>
    <FocusDrilldownContext.Provider value={{
      preNavigationFocusKey, setPreNavigationFocusKey
    }}>
      <SpatialFocusGroupContext.Provider key="collections-all-overlay" value={{
        focusable: !topChild,
      }}>
        <CollectionsAllPreview />
      </SpatialFocusGroupContext.Provider>
    </FocusDrilldownContext.Provider>
    <Outlet />
  </>
}
