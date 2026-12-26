import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_home/show-{$show_id}/')({
  component: () => <></>,
})
