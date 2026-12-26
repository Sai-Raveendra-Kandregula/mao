import { createFileRoute } from '@tanstack/react-router'
import { TitlePreview } from '../../-title'

export const Route = createFileRoute('/_home/genre-{$genre_name}/title-{$id}/')({
    component: RouteComponent,
    loader: ({ params: { id } }) => {
        const id_num = Number(id)
        return {
            id: Number.isNaN(id_num) ? 0 : id_num
        }
    }
})

function RouteComponent() {
    const { id } = Route.useLoaderData()
    return <>
        <TitlePreview key="title-overlay" id={id} />
    </>
}
