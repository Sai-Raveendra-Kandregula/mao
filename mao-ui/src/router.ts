import { createRouter } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'
import { QueryClient } from '@tanstack/react-query'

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

export const router = createRouter({ 
  routeTree,
  defaultPreload: false,
  scrollRestoration: false,
  context: {
    queryClient
  }
 })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
