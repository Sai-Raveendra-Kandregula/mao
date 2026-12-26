import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_home/genre-{$genre_name}/')({
  component: () => <></>,
})