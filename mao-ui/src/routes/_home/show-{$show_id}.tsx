import { createFileRoute } from '@tanstack/react-router'
import { useRouteFocusMemory } from '#lib/focus-memory'
import { ShowPreview } from './-show'

export const Route = createFileRoute('/_home/show-{$show_id}')({
  component: RouteComponent,
  loader: ({ params: { show_id } }) => {
    const showId = Number.parseInt(show_id, 10)
    return { show_id: Number.isNaN(showId) ? 0 : showId }
  },
})

function RouteComponent() {
  const { show_id } = Route.useLoaderData()
  const { isRestored } = useRouteFocusMemory({
    routeKey: `/show-${show_id}`,
    scrollContainerId: 'show-preview-scroll',
  })
  return (
    <div className={`transition-opacity duration-200 ${isRestored ? 'opacity-100' : 'opacity-0'}`}>
      <ShowPreview key={`show-overlay-${show_id}`} showId={show_id} />
    </div>
  )
}
