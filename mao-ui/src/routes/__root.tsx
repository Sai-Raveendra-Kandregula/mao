import { createRootRoute, useNavigate, useRouterState, type LinkComponentProps } from '@tanstack/react-router'
// import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'
import { PawPrintIcon } from 'lucide-react'
import { useEffect } from 'react'
import { useHeaderContext } from '../context/header'
import { cn } from 'cn'
import { LinkButton } from '#components/linkbutton'
import { useGetUnmatchedMedia } from '../api/generated/hooks/useGetUnmatchedMedia'
import { initPlatform } from '../lib/platform'
import {
  initSpatialNavigation,
  useFocusable,
  FocusContext,
  setFocus,
  doesFocusableExist,
} from '../lib/spatial-navigation'
import { FrozenOutlet } from '#components/animated-outlet'
import { AnimatePresence } from 'motion/react'

function HeaderNavButton({
  to,
  children,
  className,
  focusKey,
  forceFocus,
}: {
  to: LinkComponentProps['to']
  children: React.ReactNode
  className?: string
  focusKey?: string
  forceFocus?: boolean
}) {
  const navigate = useNavigate()
  const { ref, focused } = useFocusable({
    focusKey,
    forceFocus,
    onEnterPress: () => {
      navigate({ to: to })
    },
  })

  useEffect(() => {
    if (focused) {
      const scrollContainer =
        document.querySelector('[data-slot="scroll-area-viewport"]') ||
        document.querySelector('main')?.parentElement
      if (scrollContainer && typeof scrollContainer.scrollTo === 'function') {
        scrollContainer.scrollTo({ top: 0, behavior: 'smooth' })
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    }
  }, [focused])

  return (
    <LinkButton
      ref={ref}
      tabIndex={0}
      variant={focused ? 'secondary' : 'header'}
      size="header"
      to={to as any}
      activeProps={{
        variant: 'secondary',
      }}
      className={cn(
        className,
        focused && 'ring-2 ring-white bg-white! text-black!'
      )}
    >
      {children}
    </LinkButton>
  )
}

const RootLayout = () => {
  const { type } = useHeaderContext()
  const { data: unmatchedData } = useGetUnmatchedMedia({
    query: { limit: 1 },
  })
  const totalUnmatched = unmatchedData?.total || 0

  const { ref: headerFocusRef, focusKey: headerFocusKey } = useFocusable({
    focusKey: 'NAV_HEADER',
    trackChildren: true,
  })

  const pathname = useRouterState({ select: (s) => s.location.pathname })

  useEffect(() => {
    initPlatform()
    const cleanup = initSpatialNavigation()
    return cleanup
  }, [])

  // Guarantee default focus whenever navigating between routes or returning via Back button
  useEffect(() => {
    const timer = setTimeout(() => {
      const cleanPath = pathname.replace(/\/+$/, '') || '/'
      if (cleanPath === '/') {
        if (doesFocusableExist('HERO_SPOTLIGHT')) {
          setFocus('HERO_SPOTLIGHT')
        } else if (doesFocusableExist('NAV_HOME')) {
          setFocus('NAV_HOME')
        }
      } else if (cleanPath === '/library') {
        if (doesFocusableExist('NAV_LIBRARY')) {
          setFocus('NAV_LIBRARY')
        }
      }
    }, 60)
    return () => clearTimeout(timer)
  }, [pathname])

  return (
    <>
      <header
        className={cn(
          'grid grid-cols-[1fr_auto_1fr] gap-3',
          'sticky',
          type === 'floating' && 'fixed',
          type === 'hidden' && 'hidden',
          'top-0 h-24 px-6 w-full bg-linear-to-b from-black to-transparent z-100'
        )}
      >
        <div className="h-full pl-6 flex items-center gap-3">
          <span title="Mao" className="flex items-center gap-2">
            <PawPrintIcon />
          </span>
        </div>
        <FocusContext.Provider value={headerFocusKey}>
          <div
            ref={headerFocusRef}
            className="h-full pl-6 flex items-center gap-2.5 *:cursor-pointer bg-transparent transition-transform scale-90 hover:scale-100 focus-within:scale-100"
          >
            <HeaderNavButton to="/" focusKey="NAV_HOME" forceFocus={true}>
              Home
            </HeaderNavButton>
            <HeaderNavButton to="/library" focusKey="NAV_LIBRARY">
              Library
            </HeaderNavButton>
            <HeaderNavButton
              to="/settings"
              focusKey="NAV_MANAGE"
              className="relative inline-flex items-center gap-1.5"
            >
              <span>Manage</span>
              {totalUnmatched > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-zinc-950">
                  {totalUnmatched}
                </span>
              )}
            </HeaderNavButton>
          </div>
        </FocusContext.Provider>
      </header>
      <div
        className={cn(
          'fixed h-screen w-screen top-0',
          'bg-linear-to-b from-violet-800/20 to-transparent -z-2'
        )}
      />
      <AnimatePresence mode='popLayout'>
        <FrozenOutlet />
      </AnimatePresence>
      {/* <TanStackRouterDevtools /> */}
    </>
  )
}

export const Route = createRootRoute({ component: RootLayout })