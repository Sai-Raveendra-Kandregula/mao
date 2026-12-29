import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'

const navigateMock = vi.fn()
const logoutMock = vi.fn()
let mockPathname = '/'
const focusableHandlers = new Map<string, any>()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createRootRouteWithContext: () => (opts: any) => ({
      ...opts,
      options: opts,
    }),
    useNavigate: () => navigateMock,
    useLocation: () => ({ pathname: mockPathname }),
    useRouterState: ({ select }: any) => select({ location: { pathname: mockPathname } }),
    useMatches: () => [],
    useMatchRoute: () => ({ to }: any) => to === mockPathname,
    Outlet: () => <div data-testid="root-outlet" />,
    Link: ({ children, activeOptions: _ao, ...rest }: any) => <a href="#" {...rest}>{children}</a>,
  }
})

vi.mock('../lib/spatial-navigation', async () => {
  const { createContext } = await import('react')
  return {
    SpatialFocusGroupContext: createContext({ focusable: true }),
    initSpatialNavigation: () => () => {},
    initNavigationTracking: vi.fn(),
    useFocusable: (opts: any) => {
      if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
      return { ref: { current: null }, focused: false, focusKey: opts?.focusKey || 'MOCK' }
    },
    FocusContext: { Provider: ({ children }: any) => children },
    setFocus: vi.fn(),
    doesFocusableExist: () => true,
    getCurrentFocusKey: () => null,
  }
})

let mockIsTV = false
vi.mock('../lib/platform', () => ({
  initPlatform: vi.fn(),
  isWebOS: () => mockIsTV,
}))

let mockAuthState = {
  isSetup: true as boolean | undefined,
  isCheckingSetup: false,
  token: 'tok' as string | null,
  user: { id: 1, username: 'admin', is_admin: true } as any,
  activeProfile: { id: 1, name: 'Wayne' } as any,
  logout: logoutMock,
}

vi.mock('../context/auth', () => ({
  AuthProvider: ({ children }: any) => <>{children}</>,
  useAuth: () => mockAuthState,
}))

vi.mock('../context/header', () => ({
  HeaderProvider: ({ children }: any) => <>{children}</>,
  useHeaderContext: () => ({ type: 'sticky', setType: vi.fn() }),
}))

let mockScanStatus = { is_scanning: false }
vi.mock('../api/generated/hooks/useGetScanStatus', () => ({
  useGetScanStatus: () => ({ data: mockScanStatus }),
}))

vi.mock('../api/generated/hooks/useGetUnmatchedMedia', () => ({
  useGetUnmatchedMedia: () => ({ data: { total: 2 } }),
}))

vi.mock('#components/mao/profile-overlay', () => ({
  ProfileOverlay: ({ open, onOpenChange, onSwitchProfile, onSignOut }: any) =>
    open ? (
      <div data-testid="profile-overlay-mock">
        <button type="button" onClick={() => onOpenChange(false)}>CloseOverlay</button>
        <button type="button" onClick={onSwitchProfile}>SwitchProf</button>
        <button type="button" onClick={onSignOut}>SignOut</button>
      </div>
    ) : null,
}))

import { Route } from './__root'

describe('RootRoute', () => {
  it('renders navigation header, manage badge, profile button, and Outlet', () => {
    const RootComp = (Route as any).options?.component || (Route as any).component
    expect(RootComp).toBeTypeOf('function')
    const qc = new QueryClient()

    mockScanStatus = { is_scanning: true }
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <RootComp />
      </QueryClientProvider>
    )

    expect(screen.getByTestId('root-outlet')).toBeInTheDocument()
    expect(screen.getByText('Home')).toBeInTheDocument()
    expect(screen.getByText('Search')).toBeInTheDocument()
    expect(screen.getByText('Manage')).toBeInTheDocument()
    expect(screen.getByText('Wayne')).toBeInTheDocument()

    // Trigger spatial focus & enter on nav items and profile button
    act(() => {
      focusableHandlers.forEach((h) => {
        h.onArrowPress?.('down')
        h.onArrowPress?.('up')
        h.onEnterPress?.()
      })
    })

    // Profile button navigates to /profile
    fireEvent.click(screen.getByText('Wayne'))
    expect(navigateMock).toHaveBeenCalledWith({ to: '/profile' })

    // /play route renders Outlet cleanly
    mockPathname = '/play'
    rerender(
      <QueryClientProvider client={qc}>
        <RootComp />
      </QueryClientProvider>
    )
    expect(screen.getByTestId('root-outlet')).toBeInTheDocument()
    mockPathname = '/'

    // Test auth redirects when not setup / not logged in / no profile
    mockAuthState = { ...mockAuthState, isSetup: false }
    rerender(
      <QueryClientProvider client={qc}>
        <RootComp />
      </QueryClientProvider>
    )
    expect(navigateMock).toHaveBeenCalledWith({ to: '/auth/setup' })

    mockAuthState = { ...mockAuthState, isSetup: true, token: null, activeProfile: null }
    rerender(
      <QueryClientProvider client={qc}>
        <RootComp />
      </QueryClientProvider>
    )
    expect(navigateMock).toHaveBeenCalledWith({ to: '/auth/login' })

    mockAuthState = { ...mockAuthState, isSetup: true, token: 'tok', activeProfile: null }
    rerender(
      <QueryClientProvider client={qc}>
        <RootComp />
      </QueryClientProvider>
    )
    expect(navigateMock).toHaveBeenCalledWith({ to: '/profiles' })

    // Scroll + webOS exit dialog while active
    mockIsTV = true
    mockAuthState = { ...mockAuthState, isCheckingSetup: false, activeProfile: { id: 1, name: 'Wayne' } }
    rerender(
      <QueryClientProvider client={qc}>
        <RootComp />
      </QueryClientProvider>
    )
    act(() => {
      window.dispatchEvent(new Event('scroll', { bubbles: true }))
      window.dispatchEvent(new CustomEvent('mao:request-exit'))
    })
    const cancelBtn = screen.queryByRole('button', { name: /cancel|stay/i })
    if (cancelBtn) fireEvent.click(cancelBtn)

    // Checking setup loading screen
    mockAuthState = { ...mockAuthState, isCheckingSetup: true }
    rerender(
      <QueryClientProvider client={qc}>
        <RootComp />
      </QueryClientProvider>
    )
    mockIsTV = false
    mockAuthState = { ...mockAuthState, isCheckingSetup: false, activeProfile: { id: 1, name: 'Wayne' } }
  })

  it('ignores nested native scroll events and shrinks header only on mao:root-scroll', () => {
    vi.useFakeTimers()
    mockPathname = '/settings'
    mockIsTV = false
    mockAuthState = { ...mockAuthState, isCheckingSetup: false, activeProfile: { id: 1, name: 'Wayne' } }
    const RootComp = (Route as any).options?.component || (Route as any).component
    const qc = new QueryClient()

    const { container } = render(
      <QueryClientProvider client={qc}>
        <RootComp />
      </QueryClientProvider>
    )

    const header = container.querySelector('header')!
    const nested = document.createElement('div')
    Object.defineProperty(nested, 'scrollTop', { value: 600, configurable: true })
    document.body.appendChild(nested)

    act(() => {
      nested.dispatchEvent(new Event('scroll'))
      vi.advanceTimersByTime(100)
    })
    expect(header.className).not.toContain('pt-8')

    act(() => {
      window.dispatchEvent(new CustomEvent('mao:root-scroll', { detail: { scrollTop: 600 } }))
      vi.advanceTimersByTime(100)
    })
    expect(header.className).toContain('pt-8')

    nested.remove()
    mockPathname = '/'
    vi.useRealTimers()
  })
})
