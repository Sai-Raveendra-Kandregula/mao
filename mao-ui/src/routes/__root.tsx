import { createRootRouteWithContext, Outlet, useMatchRoute, useNavigate, useRouterState, type LinkComponentProps } from '@tanstack/react-router'
// import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'
import { PawPrintIcon, Search } from 'lucide-react'
import { useEffect, useState, useRef } from 'react'
import { useHeaderContext } from '../context/header'
import { cn } from 'cn'
import { LinkButton } from '#components/linkbutton'
import { Button } from '#components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '#components/ui/dialog'
import { useGetScanStatus } from '../api/generated/hooks/useGetScanStatus'
import { RefreshCw } from 'lucide-react'
import { initPlatform, isWebOS } from '../lib/platform'
import { ProfileMenuDialog } from '#components/mao/profile-menu-dialog'
import { useAuth } from '../context/auth'
import { getSavedHomeScroll, clearSavedHomeScroll } from '#lib/scroll-memory'
import {
  initSpatialNavigation,
  initNavigationTracking,
  useFocusable,
  FocusContext,
  setFocus,
  doesFocusableExist,
} from '../lib/spatial-navigation'
import type { QueryClient } from '@tanstack/react-query'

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
    onArrowPress: (direction) => {
      if (direction === 'down') {
        if (doesFocusableExist('HERO_SPOTLIGHT')) {
          void setFocus('HERO_SPOTLIGHT')
          return false
        }
        if (doesFocusableExist('SEARCH_KEY_A')) {
          void setFocus('SEARCH_KEY_A')
          return false
        }
        if (doesFocusableExist('SEARCH_INPUT')) {
          void setFocus('SEARCH_INPUT')
          return false
        }
      }
      return true
    },
    onEnterPress: () => {
      if (to === '/') {
        clearSavedHomeScroll()
      } else if (to === '/search' && typeof window !== 'undefined') {
        window.sessionStorage.removeItem('mao_search_focus')
      }
      navigate({ to: to })
    },
  })
  const matchRoute = useMatchRoute()
  const active = matchRoute({
    to,
  })

  return (
    <LinkButton
      ref={ref}
      tabIndex={0}
      variant={focused || !!active ? 'secondary' : 'header'}
      size="header"
      to={to as any}
      activeOptions={{
        includeSearch: false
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

function HeaderProfileButton({
  focusKey,
  className,
  onClick,
  children,
}: {
  focusKey: string
  className?: string
  onClick: () => void
  children: React.ReactNode
}) {
  const { ref, focused } = useFocusable({
    focusKey,
    onEnterPress: onClick,
  })

  return (
    <Button
      ref={ref}
      type="button"
      variant={focused ? 'secondary' : 'header'}
      size="header"
      onClick={onClick}
      className={cn(
        className,
        'cursor-pointer',
        focused && 'ring-2 ring-white bg-white! text-black!'
      )}
    >
      {children}
    </Button>
  )
}

function ExitConfirmDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [activeBtn, setActiveBtn] = useState<'cancel' | 'exit'>('cancel')
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null)
  const exitButtonRef = useRef<HTMLButtonElement | null>(null)

  const { ref: dialogRef, focusKey: dialogFocusKey } = useFocusable({
    focusKey: 'EXIT_DIALOG_CONTAINER',
    isFocusBoundary: true,
    focusable: open,
    trackChildren: true,
  })

  const { ref: cancelRef, focused: cancelFocused } = useFocusable({
    focusKey: 'EXIT_DIALOG_CANCEL',
    focusable: open,
    onEnterPress: () => {
      onOpenChange(false)
    },
    onArrowPress: (direction) => {
      if (direction === 'right') {
        setActiveBtn('exit')
        setFocus('EXIT_DIALOG_CONFIRM')
        exitButtonRef.current?.focus()
        return false
      }
      return true
    },
  })

  const { ref: exitRef, focused: exitFocused } = useFocusable({
    focusKey: 'EXIT_DIALOG_CONFIRM',
    focusable: open,
    onEnterPress: () => {
      handleExit()
    },
    onArrowPress: (direction) => {
      if (direction === 'left') {
        setActiveBtn('cancel')
        setFocus('EXIT_DIALOG_CANCEL')
        cancelButtonRef.current?.focus()
        return false
      }
      return true
    },
  })

  const handleExit = () => {
    const webos = (window as any).webOS
    if (webos && typeof webos.platformBack === 'function') {
      try {
        webos.platformBack()
      } catch (_) {}
    }
    window.close()
  }

  // When dialog opens, reset active button to 'cancel' and focus it
  useEffect(() => {
    if (open) {
      setActiveBtn('cancel')
      const timer = setTimeout(() => {
        setFocus('EXIT_DIALOG_CANCEL')
        cancelButtonRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [open])

  // Listen for mao:close-dialog event (e.g. Back button pressed while dialog open)
  useEffect(() => {
    const handleClose = () => {
      if (open) {
        onOpenChange(false)
      }
    }
    window.addEventListener('mao:close-dialog', handleClose)
    return () => window.removeEventListener('mao:close-dialog', handleClose)
  }, [open, onOpenChange])

  // Dedicated remote/keyboard handler while dialog is open:
  // Guarantees TV remote arrow keys toggle between Cancel and Exit without interference
  useEffect(() => {
    if (!open) return

    const handleDialogKeyDown = (e: KeyboardEvent) => {
      const keyCode = e.keyCode

      // WebOS Back button (461) or Escape (27): dismiss dialog
      if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        onOpenChange(false)
        return
      }

      // Arrow Left / Left key: select Cancel
      if (keyCode === 37 || e.key === 'ArrowLeft' || e.key === 'Left') {
        e.preventDefault()
        e.stopPropagation()
        setActiveBtn('cancel')
        setFocus('EXIT_DIALOG_CANCEL')
        cancelButtonRef.current?.focus()
        return
      }

      // Arrow Right / Right key: select Exit
      if (keyCode === 39 || e.key === 'ArrowRight' || e.key === 'Right') {
        e.preventDefault()
        e.stopPropagation()
        setActiveBtn('exit')
        setFocus('EXIT_DIALOG_CONFIRM')
        exitButtonRef.current?.focus()
        return
      }

      // Enter / OK (13 / 28): execute active button
      if (keyCode === 13 || keyCode === 28 || e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        if (activeBtn === 'exit') {
          handleExit()
        } else {
          onOpenChange(false)
        }
        return
      }
    }

    window.addEventListener('keydown', handleDialogKeyDown, true)
    return () => window.removeEventListener('keydown', handleDialogKeyDown, true)
  }, [open, activeBtn, onOpenChange])

  const isCancelFocused = cancelFocused || activeBtn === 'cancel'
  const isExitFocused = exitFocused || activeBtn === 'exit'

  if (!isWebOS()) {
    return null
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="max-w-md p-6 rounded-2xl shadow-2xl">
        <FocusContext.Provider value={dialogFocusKey}>
          <div ref={dialogRef} className="flex flex-col gap-4">
            <DialogHeader className="gap-2">
              <DialogTitle className="text-xl font-bold text-white">Exit Mao</DialogTitle>
              <DialogDescription className="text-sm text-zinc-400">
                Are you sure you want to exit the application?
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4 flex flex-row justify-end gap-3 bg-transparent p-0 border-t-0">
              <Button
                ref={(el) => {
                  cancelRef.current = el
                  cancelButtonRef.current = el
                }}
                variant="secondary"
                tabIndex={0}
                onClick={() => onOpenChange(false)}
                className={cn(
                  'px-6 py-2 text-sm font-medium transition-all cursor-pointer',
                  isCancelFocused && 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900 bg-white text-black'
                )}
              >
                Cancel
              </Button>
              <Button
                ref={(el) => {
                  exitRef.current = el
                  exitButtonRef.current = el
                }}
                variant="destructive"
                tabIndex={0}
                onClick={handleExit}
                className={cn(
                  'px-6 py-2 text-sm font-medium bg-red-600 hover:bg-red-700 text-white transition-all cursor-pointer',
                  isExitFocused && 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900 bg-red-500'
                )}
              >
                Exit
              </Button>
            </DialogFooter>
          </div>
        </FocusContext.Provider>
      </DialogContent>
    </Dialog>
  )
}

const RootLayout = () => {
  const navigate = useNavigate()
  const { type } = useHeaderContext()
  const { user, activeProfile, isSetup, isCheckingSetup, token, logout } = useAuth()
  const showManage = !isWebOS() && Boolean(user?.is_admin)

  const { data: scanStatus } = useGetScanStatus({
    query: {
      enabled: showManage,
      refetchInterval: (query) => (query.state.data?.is_scanning ? 1500 : 8000),
    },
  })
  const totalUnmatched = scanStatus?.unmatched_count ?? 0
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
  const cleanPath = pathname.replace(/\/+$/, '') || '/'

  const preferredNavKey = cleanPath.startsWith('/search')
    ? 'NAV_SEARCH'
    : cleanPath.startsWith('/settings') && showManage
      ? 'NAV_MANAGE'
      : 'NAV_HOME'

  const { ref: headerFocusRef, focusKey: headerFocusKey } = useFocusable({
    focusKey: 'NAV_HEADER',
    preferredChildFocusKey: preferredNavKey,
    saveLastFocusedChild: false,
    trackChildren: true,
    focusable: type !== 'hidden' && !profileMenuOpen && !exitDialogOpen && !new URLSearchParams(window.location.search).has('title_id') && !new URLSearchParams(window.location.search).has('collection_id'),
    onArrowPress: (direction) => {
      if (direction === 'down' && doesFocusableExist('HERO_SPOTLIGHT')) {
        setFocus('HERO_SPOTLIGHT')
        return false
      }
      return true
    },
  })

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

  // Guarantee default focus whenever navigating between routes or returning via Back button
  useEffect(() => {
    if (exitDialogOpen) return

    const timer = setTimeout(() => {
      if (doesFocusableExist('TITLE_PREVIEW') || new URLSearchParams(window.location.search).has('title_id') || new URLSearchParams(window.location.search).has('collection_id')) {
        return
      }
      const cleanPath = pathname.replace(/\/+$/, '') || '/'
      if (cleanPath === '/') {
        const { focusKey: savedFocus } = getSavedHomeScroll()
        if (savedFocus && savedFocus !== 'HERO_SPOTLIGHT') {
          // Home route restores its own saved card focus once rendered
          return
        }
        if (doesFocusableExist('HERO_SPOTLIGHT')) {
          setFocus('HERO_SPOTLIGHT')
        } else if (doesFocusableExist('NAV_HOME')) {
          setFocus('NAV_HOME')
        }
      }
    }, 60)
    return () => clearTimeout(timer)
  }, [exitDialogOpen, pathname])

  const [isScrolled, setIsScrolled] = useState(false)

  useEffect(() => {
    setIsScrolled(false)
    const handleScroll = (e: Event) => {
      const target = e.target as HTMLElement | Document | null
      const top =
        target instanceof HTMLElement
          ? target.scrollTop
          : window.scrollY || document.documentElement.scrollTop || 0
      setIsScrolled(top > 20)
    }
    window.addEventListener('scroll', handleScroll, true)
    return () => window.removeEventListener('scroll', handleScroll, true)
  }, [pathname])

  useEffect(() => {
    if(isWebOS()){
      document.getElementsByTagName('html')[0].style.fontSize = "calc(2px + 1vmax)"
    }
  }, [])

  return (
    <>
      <header
        ref={headerFocusRef}
        className={cn(
          'grid grid-cols-[1fr_auto_1fr] gap-3',
          'relative',
          type === 'floating' && 'absolute',
          type === 'hidden' && 'hidden',
          'top-0 h-24 px-6 w-full z-100 transition-colors duration-200',
          isScrolled && 'bg-linear-to-b from-popover/90 via-popover/50 via-55% to-transparent'
        )}
      >
        <div className="h-full pl-6 flex items-center gap-3">
          <span title="Mao" className="flex items-center gap-2">
            <PawPrintIcon />
          </span>
        </div>
        <FocusContext.Provider value={headerFocusKey}>
          <div
            className="h-full pl-6 flex items-center gap-2.5 *:cursor-pointer bg-transparent transition-transform scale-90 hover:scale-100 focus-within:scale-100"
          >
            <HeaderNavButton to="/" focusKey="NAV_HOME">
              Home
            </HeaderNavButton>
            <HeaderNavButton to="/search" focusKey="NAV_SEARCH">
              <Search className="size-4" />
              <span>Search</span>
            </HeaderNavButton>
            {showManage && (
              <HeaderNavButton
                to="/settings"
                focusKey="NAV_MANAGE"
                className="relative inline-flex items-center gap-1.5"
              >
                <span>Manage</span>
                {scanStatus?.is_scanning && (
                  <RefreshCw className="size-3.5 animate-spin text-amber-400" />
                )}
                {totalUnmatched > 0 && (
                  <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-zinc-950">
                    {totalUnmatched}
                  </span>
                )}
              </HeaderNavButton>
            )}
          </div>
          <div className="h-full pr-6 flex items-center justify-end gap-3">
            {activeProfile && (
              <HeaderProfileButton
                focusKey="NAV_PROFILE"
                onClick={() => setProfileMenuOpen(true)}
                className="h-10 px-3.5 gap-2 rounded-full bg-muted/80 border border-white/10"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-foreground text-xs font-bold border border-white/10">
                  {activeProfile.name ? activeProfile.name[0].toUpperCase() : 'P'}
                </span>
                <span className="text-sm font-medium">{activeProfile.name}</span>
              </HeaderProfileButton>
            )}
          </div>
        </FocusContext.Provider>
      </header>
      <div
        className={cn(
          'fixed h-screen w-screen top-0',
          'bg-linear-to-b from-violet-800/20 to-transparent -z-2'
        )}
      />
      <Outlet />
      <ProfileMenuDialog
        open={profileMenuOpen}
        onOpenChange={setProfileMenuOpen}
        profileName={activeProfile?.name}
        onSwitchProfile={() => void navigate({ to: '/profiles' })}
        onSignOut={() => void logout()}
      />
      {isWebOS() && <ExitConfirmDialog open={exitDialogOpen} onOpenChange={setExitDialogOpen} />}
    </>
  )
}

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({ component: RootLayout })