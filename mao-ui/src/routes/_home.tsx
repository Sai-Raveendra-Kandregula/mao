import { createFileRoute, Outlet} from '@tanstack/react-router'
import { useDocumentTitle } from '#hooks/use-document-title'
import { AnimatePresence } from 'motion/react'
import z from 'zod'
import { TitlePreview } from './_home/-title'

const qParams = z.object({
    title_id: z.int().optional(),
    fromTrigger: z.string().default("").catch("").optional(),
})

export const Route = createFileRoute('/_home')({
  component: Index,
  validateSearch: qParams,
})

function Index() {
  useDocumentTitle('Mao')

  const { title_id } = Route.useSearch()

  return <AnimatePresence mode='popLayout'>
        <Outlet />
        {
          title_id && <TitlePreview />
        }
      </AnimatePresence>
}
