import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_home/all-collections/collection-$id')({
  component: RouteComponent,
})

function RouteComponent() {
  const {id} = Route.useParams()
  return <div>Hello "/_home/all-collections/collection"!</div>
}
