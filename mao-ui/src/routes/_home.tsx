import { createFileRoute, Outlet} from '@tanstack/react-router'
import { useDocumentTitle } from '#hooks/use-document-title'
import { AnimatePresence } from 'motion/react'
import z from 'zod'
import { TitlePreview } from './_home/-title'
import { CollectionPreview } from './_home/-collection'
import { GenrePreview } from './_home/-genre'
import { SpatialFocusGroupContext } from '#lib/spatial-navigation'

const qParams = z.object({
    title_id: z.int().optional(),
    collection_id: z.int().optional(),
    genre_name: z.string().optional(),
    fromTrigger: z.string().default("").catch("").optional(),
})

export const Route = createFileRoute('/_home')({
  component: Index,
  validateSearch: qParams,
})

function Index() {
  useDocumentTitle('Mao')

  const { title_id, collection_id, genre_name } = Route.useSearch()

  return <AnimatePresence mode='popLayout'>
        <SpatialFocusGroupContext.Provider key="home-outlet" value={{ focusable: !title_id && !collection_id && !genre_name }}>
          <Outlet />
        </SpatialFocusGroupContext.Provider>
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
          title_id && <TitlePreview key="title-overlay" />
        }
      </AnimatePresence>
}
