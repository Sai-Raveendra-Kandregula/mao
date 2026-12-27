import { createFileRoute } from '@tanstack/react-router'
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
  return <ShowPreview key={`show-overlay-${show_id}`} showId={show_id} />
}
