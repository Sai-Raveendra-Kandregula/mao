import { createRouter, type ErrorComponentProps } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'
import { QueryClient } from '@tanstack/react-query'
import { ErrorScreen, extractErrorMessage } from '#components/error-screen'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10 * 60 * 1000, // 10 minutes: library data is stable
      gcTime: 60 * 60 * 1000, // 1 hour cache retention
      refetchOnWindowFocus: false, // Prevent TV / webview focus refetch storms
      refetchOnMount: false, // Serve from cache immediately on route back / remount
      refetchOnReconnect: false,
      retry: 1,
    },
  },
})

function DefaultErrorComponent({ error, reset }: ErrorComponentProps) {
  const { message, details } = extractErrorMessage(
    error,
    'An unexpected error occurred while loading this page.'
  )

  return (
    <ErrorScreen
      title="Something went wrong"
      message={message}
      details={details}
      onRetry={() => {
        queryClient.invalidateQueries()
        reset()
      }}
      onBack={() => {
        if (window.history.length > 1) {
          window.history.back()
        } else {
          router.navigate({ to: '/' })
        }
      }}
    />
  )
}

if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual'
}

export const router = createRouter({ 
  routeTree,
  defaultPreload: false,
  scrollRestoration: false,
  defaultErrorComponent: DefaultErrorComponent,
  context: {
    queryClient
  }
 })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
