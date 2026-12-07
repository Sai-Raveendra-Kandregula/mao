import { createFileRoute, Outlet} from '@tanstack/react-router'
import { useDocumentTitle } from '#hooks/use-document-title'
import { AnimatePresence } from 'motion/react'
import z from 'zod'
import { TitlePreview } from './_home/-title'
import { CollectionPreview } from './_home/-collection'
import { SpatialFocusGroupContext } from '#lib/spatial-navigation'

const qParams = z.object({
    title_id: z.int().optional(),
    collection_id: z.int().optional(),
    fromTrigger: z.string().default("").catch("").optional(),
})

export const Route = createFileRoute('/_home')({
  component: Index,
  validateSearch: qParams,
})

function Index() {
  useDocumentTitle('Mao')

  const { title_id, collection_id } = Route.useSearch()

  return <AnimatePresence>
        <SpatialFocusGroupContext.Provider value={{ focusable: !title_id && !collection_id }}>
          <Outlet />
        </SpatialFocusGroupContext.Provider>
        {
          collection_id && (
            <SpatialFocusGroupContext.Provider value={{ focusable: !title_id }}>
              <CollectionPreview />
            </SpatialFocusGroupContext.Provider>
          )
        }
        {
          title_id && <TitlePreview />
        }
      </AnimatePresence>
}
