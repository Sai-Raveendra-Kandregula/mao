import { createFileRoute } from '@tanstack/react-router'
import { useRouteFocusMemory } from '#lib/focus-memory'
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
  const { isRestored } = useRouteFocusMemory({
    routeKey: `/person-${id}`,
    scrollContainerId: 'person-results-scroll',
  })
  return (
    <div className={`transition-opacity duration-200 ${isRestored ? 'opacity-100' : 'opacity-0'}`}>
      <PersonPreview key={`person-overlay-${id}`} id={id} />
    </div>
  )
}
