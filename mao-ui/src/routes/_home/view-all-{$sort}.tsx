import { createFileRoute } from '@tanstack/react-router'
import { useRouteFocusMemory } from '#lib/focus-memory'
import { ViewAllPreview } from './-view-all'

export const Route = createFileRoute('/_home/view-all-{$sort}')({
  component: RouteComponent,
})

function RouteComponent() {
  const { sort } = Route.useParams()
  const { isRestored } = useRouteFocusMemory({
    routeKey: `/view-all-${sort}`,
    scrollContainerId: 'view-all-preview-scroll',
  })
  return (
    <div className={`transition-opacity duration-200 ${isRestored ? 'opacity-100' : 'opacity-0'}`}>
      <ViewAllPreview key={`view-all-overlay-${sort}`} sort={sort as any} />
    </div>
  )
}
