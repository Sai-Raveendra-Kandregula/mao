import { createFileRoute } from '@tanstack/react-router'
import { CollectionPreview } from './-collection'
import { useRouteFocusMemory } from '#lib/focus-memory'

export const Route = createFileRoute('/_home/collection-{$col_id}')({
  component: RouteComponent,
  loader: ({ params: { col_id } }) => {
    const id_num = Number(col_id)
    return {
      id: Number.isNaN(id_num) ? 0 : id_num,
    }
  },
})

function RouteComponent() {
  const navigate = Route.useNavigate()
  const { id } = Route.useLoaderData()

  const { isRestored } = useRouteFocusMemory({
    routeKey: `/collection-${id}`,
  })

  return (
    <div className={`transition-opacity duration-200 ${isRestored ? 'opacity-100' : 'opacity-0'}`}>
      <CollectionPreview
        id={id}
        hasTitleOpen={false}
        onTitleSelect={(m) => {
          void navigate({
            to: '/title-{$id}',
            params: { id: `${m.id}` },
          })
        }}
      />
    </div>
  )
}
