import { createFileRoute, Outlet} from '@tanstack/react-router'
import { useDocumentTitle } from '#hooks/use-document-title'
import z from 'zod'
import { TitlePreview } from './_home/-title'
import { ShowPreview } from './_home/-show'
import { CollectionPreview } from './_home/-collection'
import { CollectionsAllPreview } from './_home/-collections-all'
import { GenrePreview } from './_home/-genre'
import { PersonPreview } from './_home/-person'
import { ViewAllPreview } from './_home/-view-all'
import { SpatialFocusGroupContext } from '#lib/spatial-navigation'

const qParams = z.object({
    title_id: z.int().optional(),
    show_id: z.int().optional(),
    collection_id: z.int().optional(),
    genre_name: z.string().optional(),
    person_id: z.int().optional(),
    view_all_sort: z.enum(['recently_added', 'recently_released', 'rating', 'title_asc', 'title_desc']).optional(),
    collections_all: z.boolean().optional(),
    fromTrigger: z.string().default("").catch("").optional(),
})

export const Route = createFileRoute('/_home')({
  component: Index,
  validateSearch: qParams,
})

function Index() {
  useDocumentTitle('Mao')

  const { title_id, show_id, collection_id, genre_name, person_id, view_all_sort, collections_all } = Route.useSearch()

  return <>
        <SpatialFocusGroupContext.Provider key="home-outlet" value={{ focusable: !title_id && !show_id && !collection_id && !genre_name && !person_id && !view_all_sort && !collections_all }}>
          <Outlet />
        </SpatialFocusGroupContext.Provider>
        {
          collections_all && (
            <SpatialFocusGroupContext.Provider key="collections-all-overlay" value={{ focusable: !title_id && !show_id && !collection_id && !person_id }}>
              <CollectionsAllPreview />
            </SpatialFocusGroupContext.Provider>
          )
        }
        {
          collection_id && (
            <SpatialFocusGroupContext.Provider key="collection-overlay" value={{ focusable: !title_id && !show_id && !person_id }}>
              <CollectionPreview />
            </SpatialFocusGroupContext.Provider>
          )
        }
        {
          genre_name && (
            <SpatialFocusGroupContext.Provider key="genre-overlay" value={{ focusable: !title_id && !show_id && !person_id }}>
              <GenrePreview />
            </SpatialFocusGroupContext.Provider>
          )
        }
        {
          view_all_sort && (
            <SpatialFocusGroupContext.Provider key="view-all-overlay" value={{ focusable: !title_id && !show_id && !person_id }}>
              <ViewAllPreview />
            </SpatialFocusGroupContext.Provider>
          )
        }
        {
          person_id && (
            <SpatialFocusGroupContext.Provider key="person-overlay" value={{ focusable: !title_id && !show_id }}>
              <PersonPreview />
            </SpatialFocusGroupContext.Provider>
          )
        }
        {
          show_id && <ShowPreview key="show-overlay" />
        }
        {
          title_id && <TitlePreview key="title-overlay" />
        }
      </>
}
