import { createFileRoute } from '@tanstack/react-router'
import { ShowPreview } from '../-show'

export const Route = createFileRoute('/_home/show-{$show_id}')({
    component: RouteComponent,
    loader: ({ params: { show_id } }) => {
        const showId = Number.parseInt(show_id)
        return {
            show_id : showId
        }
    }
})

function RouteComponent() {
    const { show_id } = Route.useLoaderData()
    return <ShowPreview key="show-overlay" showId={show_id} />
}
