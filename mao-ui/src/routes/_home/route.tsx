import { createFileRoute, Outlet, useChildMatches } from '@tanstack/react-router'
import { useDocumentTitle } from '#hooks/use-document-title'
import z from 'zod'
import { TitlePreview } from './-title'
import { ShowPreview } from './-show'
import { CollectionPreview } from './-collection'
import { CollectionsAllPreview } from './-collections-all'
import { GenrePreview } from './-genre'
import { PersonPreview } from './-person'
import { ViewAllPreview } from './-view-all'
import { doesFocusableExist, getCurrentFocusKey, setFocus, SpatialFocusGroupContext } from '#lib/spatial-navigation'
import { HomePage } from './-home-page'
import { clearSavedHomeScroll, getSavedHomeScroll } from '#lib/scroll-memory'
import { useEffect } from 'react'

const qParams = z.object({
  title_id: z.int().optional(),
  show_id: z.int().optional(),
  collection_id: z.int().optional(),
  genre_name: z.string().optional(),
  person_id: z.int().optional(),
  view_all_sort: z.enum(['recently_added', 'recently_released', 'rating', 'title_asc', 'title_desc']).optional(),
  fromTrigger: z.string().default("").catch("").optional(),
})

export const Route = createFileRoute('/_home')({
  component: Index,
  validateSearch: qParams,
})

function Index() {
  useDocumentTitle('Mao')

  const { focusKey: savedFocus } = getSavedHomeScroll()

  const { title_id, show_id, collection_id, genre_name, person_id, view_all_sort } = Route.useSearch()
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
  // const isNonIndexMatch = childRoutes.length > 0 && (childRoutes.at(0).)

  return <>
    <SpatialFocusGroupContext.Provider key="home-outlet" value={{ focusable: (childRoutes.length === 0) && !title_id && !show_id && !collection_id && !genre_name && !person_id && !view_all_sort }}>
      <HomePage />
    </SpatialFocusGroupContext.Provider>
    <Outlet />
    {
      collection_id && (
        <SpatialFocusGroupContext.Provider key="collection-overlay" value={{ focusable: !title_id && !show_id && !person_id }}>
          <CollectionPreview />
        </SpatialFocusGroupContext.Provider>
      )
    }
    {
      genre_name && (
        <SpatialFocusGroupContext.Provider key="genre-overlay" value={{ focusable: !title_id && !show_id && !person_id }}>
          <GenrePreview />
        </SpatialFocusGroupContext.Provider>
      )
    }
    {
      view_all_sort && (
        <SpatialFocusGroupContext.Provider key="view-all-overlay" value={{ focusable: !title_id && !show_id && !person_id }}>
          <ViewAllPreview />
        </SpatialFocusGroupContext.Provider>
      )
    }
    {
      person_id && (
        <SpatialFocusGroupContext.Provider key="person-overlay" value={{ focusable: !title_id && !show_id }}>
          <PersonPreview />
        </SpatialFocusGroupContext.Provider>
      )
    }
    {
      show_id && <ShowPreview key="show-overlay" />
    }
    {
      title_id && <TitlePreview key="title-overlay" />
    }
  </>
}
