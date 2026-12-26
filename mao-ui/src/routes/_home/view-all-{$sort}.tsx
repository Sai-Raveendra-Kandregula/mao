import { createFileRoute } from '@tanstack/react-router'
import { ViewAllPreview } from './-view-all'

export const Route = createFileRoute('/_home/view-all-{$sort}')({
  component: RouteComponent,
})

function RouteComponent() {
  const { sort } = Route.useParams()
  return <ViewAllPreview sort={sort as any} />
}
