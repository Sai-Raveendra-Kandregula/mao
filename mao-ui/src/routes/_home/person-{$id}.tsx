import { createFileRoute } from '@tanstack/react-router'
import { PersonPreview } from './-person'

export const Route = createFileRoute('/_home/person-{$id}')({
  component: RouteComponent,
  loader: ({ params: { id } }) => {
    const idNum = Number(id)
    return {
      id: Number.isNaN(idNum) ? 0 : idNum,
    }
  },
})

function RouteComponent() {
  const { id } = Route.useLoaderData()
  return <PersonPreview id={id} />
}
