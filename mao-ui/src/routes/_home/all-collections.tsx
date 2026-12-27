import { createFileRoute } from '@tanstack/react-router'
import { CollectionsAllPreview } from './-collections-all'
import { useRouteFocusMemory } from '#lib/focus-memory'

export const Route = createFileRoute('/_home/all-collections')({
  component: RouteComponent,
})

function RouteComponent() {
  const { isRestored } = useRouteFocusMemory({
    routeKey: '/all-collections',
  })

  return (
    <div className={`transition-opacity duration-200 ${isRestored ? 'opacity-100' : 'opacity-0'}`}>
      <CollectionsAllPreview />
    </div>
  )
}
