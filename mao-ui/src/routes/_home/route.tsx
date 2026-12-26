import { createFileRoute, Outlet, useChildMatches } from '@tanstack/react-router'
import { useDocumentTitle } from '#hooks/use-document-title'
import z from 'zod'
import { doesFocusableExist, getCurrentFocusKey, setFocus, SpatialFocusGroupContext } from '#lib/spatial-navigation'
import { HomePage } from './-home-page'
import { getHomeQueryOptions } from '../../api/generated/hooks/useGetHome'
import { clearSavedHomeScroll, getSavedHomeScroll } from '#lib/scroll-memory'
import { useEffect } from 'react'

const qParams = z.object({
  fromTrigger: z.string().default("").catch("").optional(),
})

export const Route = createFileRoute('/_home')({
  component: Index,
  validateSearch: qParams,
  loader: ({ context }) => {
    void context.queryClient.query(getHomeQueryOptions())
  },
})

function Index() {
  useDocumentTitle('Mao')

  const { focusKey: savedFocus } = getSavedHomeScroll()

  const childRoutes = useChildMatches({
    select(matches) {
      if (matches.length > 0 && matches.at(0)?.routeId === "/_home/") {
        return matches.length > 1 ? matches.slice(1) : []
      }
      return matches
    },
  });
  const topChild = childRoutes.at(0)

  const isDialogOpen = () =>
    Boolean(
      document.querySelector(
        '[role="dialog"], [data-slot="dialog-content"], [data-slot="select-content"][data-open]'
      )
    )

  useEffect(() => {
    if (
      topChild ||
      isDialogOpen()
    ) {
      return
    }

    let rafId = requestAnimationFrame(() => {
      // One extra frame so newly mounted focusable children have registered with Norigin
      rafId = requestAnimationFrame(() => {
        if (isDialogOpen()) return

        if (savedFocus) {
          if (doesFocusableExist(savedFocus)) {
            void setFocus(savedFocus)
            clearSavedHomeScroll()
            return
          }
          clearSavedHomeScroll()
          if (doesFocusableExist('HERO_SPOTLIGHT')) {
            void setFocus('HERO_SPOTLIGHT')
          }
          return
        }

        const currentFocus = getCurrentFocusKey()
        if (
          (!currentFocus || currentFocus === 'SN:ROOT' || !doesFocusableExist(currentFocus)) &&
          doesFocusableExist('HERO_SPOTLIGHT')
        ) {
          void setFocus('HERO_SPOTLIGHT')
        }
      })
    })

    return () => cancelAnimationFrame(rafId)
  }, [
    topChild,
    savedFocus
  ])

  return <>
    <SpatialFocusGroupContext.Provider key="home-outlet" value={{ focusable: childRoutes.length === 0 }}>
      <HomePage />
    </SpatialFocusGroupContext.Provider>
    {childRoutes.length > 0 && (
      <div
        data-testid="home-child-backdrop"
        className="fixed inset-0 z-30 bg-muted"
        aria-hidden="true"
      />
    )}
    <Outlet />
  </>
}
