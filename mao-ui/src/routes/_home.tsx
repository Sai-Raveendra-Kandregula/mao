import { createFileRoute, Outlet} from '@tanstack/react-router'
import { useDocumentTitle } from '#hooks/use-document-title'
import { AnimatePresence } from 'motion/react'
import z from 'zod'
import { TitlePreview } from './_home/-title'
import { CollectionPreview } from './_home/-collection'
import { CollectionsAllPreview } from './_home/-collections-all'
import { GenrePreview } from './_home/-genre'
import { ViewAllPreview } from './_home/-view-all'
import { SpatialFocusGroupContext } from '#lib/spatial-navigation'

const qParams = z.object({
    title_id: z.int().optional(),
    collection_id: z.int().optional(),
    genre_name: z.string().optional(),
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

  const { title_id, collection_id, genre_name, view_all_sort, collections_all } = Route.useSearch()

  return <AnimatePresence>
        <SpatialFocusGroupContext.Provider key="home-outlet" value={{ focusable: !title_id && !collection_id && !genre_name && !view_all_sort && !collections_all }}>
          <Outlet />
        </SpatialFocusGroupContext.Provider>
        {
          collections_all && (
            <SpatialFocusGroupContext.Provider key="collections-all-overlay" value={{ focusable: !title_id && !collection_id }}>
              <CollectionsAllPreview />
            </SpatialFocusGroupContext.Provider>
          )
        }
        {
          collection_id && (
            <SpatialFocusGroupContext.Provider key="collection-overlay" value={{ focusable: !title_id }}>
              <CollectionPreview />
            </SpatialFocusGroupContext.Provider>
          )
        }
        {
          genre_name && (
            <SpatialFocusGroupContext.Provider key="genre-overlay" value={{ focusable: !title_id }}>
              <GenrePreview />
            </SpatialFocusGroupContext.Provider>
          )
        }
        {
          view_all_sort && (
            <SpatialFocusGroupContext.Provider key="view-all-overlay" value={{ focusable: !title_id }}>
              <ViewAllPreview />
            </SpatialFocusGroupContext.Provider>
          )
        }
        {
          title_id && <TitlePreview key="title-overlay" />
        }
      </AnimatePresence>
}
