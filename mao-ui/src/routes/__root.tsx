import { createRootRouteWithContext, Outlet, useNavigate, useRouterState } from '@tanstack/react-router'
import { useEffect, useState, useRef } from 'react'
import { useHeaderContext } from '../context/header'
import { cn } from 'cn'
import { initPlatform, isWebOS } from '../lib/platform'
import { ProfileOverlay } from '#components/mao/profile-overlay'
import { useAuth } from '../context/auth'
import { getSavedHomeScroll } from '#lib/scroll-memory'
import {
  initSpatialNavigation,
  initNavigationTracking,
  setFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  SpatialFocusGroupContext,
} from '../lib/spatial-navigation'
import type { QueryClient } from '@tanstack/react-query'
import { AppExitConfirmDialog } from '#components/app-exit-dialog'
import { HeaderBar } from '#components/header'
import { useDebouncedState } from '@tanstack/react-pacer'

const RootLayout = () => {
  const navigate = useNavigate()
  const { type } = useHeaderContext()
  const { activeProfile, isSetup, isCheckingSetup, token, logout } = useAuth()

  const [exitDialogOpen, setExitDialogOpen] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const prevProfileMenuOpenRef = useRef(false)

  useEffect(() => {
    if (prevProfileMenuOpenRef.current && !profileMenuOpen) {
      const timer = setTimeout(() => {
        if (doesFocusableExist('NAV_PROFILE')) {
          void setFocus('NAV_PROFILE')
        }
      }, 50)
      return () => clearTimeout(timer)
    }
    prevProfileMenuOpenRef.current = profileMenuOpen
  }, [profileMenuOpen])

  const pathname = useRouterState({ select: (s) => s.location.pathname })

  useEffect(() => {
    if (isCheckingSetup) return
    const cleanPath = pathname.replace(/\/+$/, '') || '/'

    // 1. Initial setup check
    if (isSetup === false) {
      if (cleanPath !== '/auth/setup') {
        navigate({ to: '/auth/setup' })
      }
      return
    }

    // 2. If server is set up and user is on /auth/setup
    if (isSetup === true && cleanPath === '/auth/setup') {
      if (token && activeProfile) {
        navigate({ to: '/' })
      } else if (token) {
        navigate({ to: '/profiles' })
      } else {
        navigate({ to: '/auth/login' })
      }
      return
    }

    // 3. Authentication check
    if (isSetup === true && !token && cleanPath !== '/auth/login') {
      navigate({ to: '/auth/login' })
      return
    }

    // 4. If logged in and on /auth/login
    if (token && cleanPath === '/auth/login') {
      if (activeProfile) {
        navigate({ to: '/' })
      } else {
        navigate({ to: '/profiles' })
      }
      return
    }

    // 5. Active profile check
    if (token && !activeProfile && cleanPath !== '/profiles') {
      navigate({ to: '/profiles' })
      return
    }
  }, [isSetup, isCheckingSetup, token, activeProfile, pathname, navigate])

  useEffect(() => {
    initNavigationTracking()
    initPlatform()
    const cleanup = initSpatialNavigation()
    return cleanup
  }, [])

  useEffect(() => {
    const handleRequestExit = () => {
      if (isWebOS()) {
        setExitDialogOpen(true)
      }
    }
    window.addEventListener('mao:request-exit', handleRequestExit)
    return () => window.removeEventListener('mao:request-exit', handleRequestExit)
  }, [])

  const prevFocusRef = useRef<string | null>(null)
  const wasExitDialogOpenRef = useRef(false)

  useEffect(() => {
    // Dialog just opened — remember where the user was
    if (exitDialogOpen && !wasExitDialogOpenRef.current) {
      wasExitDialogOpenRef.current = true
      const current = getCurrentFocusKey()
      if (
        current &&
        current !== 'SN:ROOT' &&
        current !== 'EXIT_DIALOG_CONTAINER' &&
        !current.startsWith('APP_EXIT_')
      ) {
        prevFocusRef.current = current
      }
      return
    }

    // Dialog just closed — restore previous focus
    if (!exitDialogOpen && wasExitDialogOpenRef.current) {
      wasExitDialogOpenRef.current = false
      const target = prevFocusRef.current
      prevFocusRef.current = null

      const raf = requestAnimationFrame(() => {
        if (target && doesFocusableExist(target)) {
          setFocus(target)
          return
        }
        if (doesFocusableExist('HERO_SPOTLIGHT')) {
          setFocus('HERO_SPOTLIGHT')
        } else if (doesFocusableExist('NAV_HOME')) {
          setFocus('NAV_HOME')
        }
      })
      return () => cancelAnimationFrame(raf)
    }
  }, [exitDialogOpen])

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      if (
        exitDialogOpen ||
        doesFocusableExist('TITLE_PREVIEW') ||
        new URLSearchParams(window.location.search).has('title_id') ||
        new URLSearchParams(window.location.search).has('collection_id')
      ) {
        return
      }
      const cleanPath = pathname.replace(/\/+$/, '') || '/'
      if (cleanPath === '/') {
        const { focusKey: savedFocus } = getSavedHomeScroll()
        if (savedFocus && savedFocus !== 'HERO_SPOTLIGHT') return

        const current = getCurrentFocusKey()
        if (current && current !== 'SN:ROOT' && doesFocusableExist(current)) return

        if (doesFocusableExist('HERO_SPOTLIGHT')) {
          setFocus('HERO_SPOTLIGHT')
        } else if (doesFocusableExist('NAV_HOME')) {
          setFocus('NAV_HOME')
        }
      }
    })
    return () => cancelAnimationFrame(raf)
  }, [pathname])

  const [isScrolled, setIsScrolled] = useDebouncedState(false, {
    wait: () => {
      if (isScrolled) {
        return 0
      }
      return 50
    }
  })

  useEffect(() => {
    setIsScrolled(false)
    if(pathname.startsWith("/search")){
      return;
    }
    
    const handleScroll = (e: Event) => {
      const target = e.target as HTMLElement | Document | null
      const top =
        target instanceof HTMLElement
          ? target.scrollTop
          : window.scrollY || document.documentElement.scrollTop || 0
      setIsScrolled(top > (window.visualViewport?.height || 80) / 4)
    }
    window.addEventListener('scroll', handleScroll, true)
    return () => window.removeEventListener('scroll', handleScroll, true)
  }, [pathname])

  useEffect(() => {
    if (isWebOS()) {
      document.getElementsByTagName('html')[0].style.fontSize = "calc(2px + 1vmax)"
    }
  }, [])

  return (
    <>
      <header
        className={cn(
          'grid grid-cols-[auto_1fr] gap-3',
          'relative',
          type === 'floating' && 'absolute',
          type === 'hidden' && 'hidden',
          'top-0 p-10 pb-0 w-full z-50 transition-[top,padding] duration-500',
          isScrolled && 'pt-8',
          // isScrolled && '-top-full',
        )}
      >
        <div className='col-start-1 my-auto'>
          <SpatialFocusGroupContext.Provider value={{
            focusable: !profileMenuOpen && !exitDialogOpen
          }}>
            <HeaderBar isScrolled={isScrolled} openProfileMenu={() => {
              setProfileMenuOpen(true)
            }
            } />
          </SpatialFocusGroupContext.Provider>
        </div>
      </header>
      <div
        className={cn(
          'fixed h-screen w-screen top-0',
          'bg-linear-to-b from-gray-800/40 to-transparent -z-2'
        )}
      />
      <Outlet />
      {/* <ProfileOverlay
        open={profileMenuOpen}
        onOpenChange={setProfileMenuOpen}
        onSwitchProfile={() => void navigate({ to: '/profiles' })}
        onSignOut={() => void logout()}
      /> */}
      {isWebOS() && <AppExitConfirmDialog open={exitDialogOpen} onOpenChange={setExitDialogOpen} />}
    </>
  )
}

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({ component: RootLayout })