import { createRouter } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'

export const router = createRouter({ 
  routeTree,
  defaultPreload: false,
  scrollRestoration: true,
 })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
