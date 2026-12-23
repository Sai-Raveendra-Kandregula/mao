import { act, renderHook, waitFor } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

const { getAuthMeMock, apiLogoutMock, invalidateQueriesMock, setQueryDataMock } = vi.hoisted(() => ({
  getAuthMeMock: vi.fn(),
  apiLogoutMock: vi.fn(),
  invalidateQueriesMock: vi.fn(),
  setQueryDataMock: vi.fn(),
}))

vi.mock('../api/generated/hooks/useGetAuthStatus', () => ({
  useGetAuthStatus: () => ({ data: { is_setup: true }, isLoading: false }),
  getAuthStatusQueryKey: () => ['auth-status'],
}))

vi.mock('../api/generated/clients/getAuthMe', () => ({
  getAuthMe: getAuthMeMock,
}))

vi.mock('../api/generated/clients/logout', () => ({
  logout: apiLogoutMock,
}))

vi.mock('../api/generated/.kubb/client', () => ({
  client: {
    interceptors: {
      request: { use: vi.fn() },
      error: { use: vi.fn() },
    },
  },
}))

vi.mock('../router', () => ({
  queryClient: {
    invalidateQueries: invalidateQueriesMock,
    setQueryData: setQueryDataMock,
  },
}))

import { AuthProvider, useAuth } from './auth'

describe('AuthContext', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
  })

  it('returns localStorage fallback when used outside AuthProvider', () => {
    localStorage.setItem('mao_token', 'fallback-tok')
    localStorage.setItem('mao_user', JSON.stringify({ id: 9, username: 'guest' }))
    localStorage.setItem('mao_active_profile', JSON.stringify({ id: 3, name: 'Guest' }))

    const { result } = renderHook(() => useAuth())
    expect(result.current.isSetup).toBe(true)
    expect(result.current.token).toBe('fallback-tok')
    expect(result.current.user).toEqual({ id: 9, username: 'guest' })
    expect(result.current.activeProfile).toEqual({ id: 3, name: 'Guest' })

    // Invalid JSON in localStorage falls back to null
    localStorage.setItem('mao_user', '{bad-json')
    localStorage.setItem('mao_active_profile', '{bad-json')
    const { result: r2 } = renderHook(() => useAuth())
    expect(r2.current.user).toBeNull()
    expect(r2.current.activeProfile).toBeNull()
  })

  it('logs in, loads active profile, selects/clears profile, and logs out', async () => {
    const user = { id: 1, username: 'wayne', role: 'admin' } as any
    const profile = { id: 5, name: 'Wayne' } as any
    getAuthMeMock.mockResolvedValue({ data: { user, active_profile: profile } })
    apiLogoutMock.mockResolvedValue({})

    const wrapper = ({ children }: PropsWithChildren) => <AuthProvider>{children}</AuthProvider>
    const { result } = renderHook(() => useAuth(), { wrapper })

    expect(result.current.isSetup).toBe(true)

    await act(async () => {
      await result.current.login('jwt-token', user)
    })

    expect(result.current.token).toBe('jwt-token')
    expect(result.current.user).toEqual(user)
    expect(result.current.activeProfile).toEqual(profile)
    expect(localStorage.getItem('mao_token')).toBe('jwt-token')

    const secondProfile = { id: 6, name: 'Kids' } as any
    act(() => {
      result.current.selectProfile(secondProfile)
    })
    expect(result.current.activeProfile).toEqual(secondProfile)

    act(() => {
      result.current.clearActiveProfile()
    })
    expect(result.current.activeProfile).toBeNull()

    await act(async () => {
      await result.current.logout()
    })
    expect(apiLogoutMock).toHaveBeenCalledTimes(1)
    expect(result.current.token).toBeNull()
    expect(result.current.user).toBeNull()
    expect(localStorage.getItem('mao_token')).toBeNull()
  })

  it('clears auth state on mao:unauthorized event and 401 refreshMe', async () => {
    localStorage.setItem('mao_token', 'stale-token')
    getAuthMeMock.mockRejectedValue({ status: 401 })

    const wrapper = ({ children }: PropsWithChildren) => <AuthProvider>{children}</AuthProvider>
    const { result } = renderHook(() => useAuth(), { wrapper })

    await waitFor(() => {
      expect(result.current.token).toBeNull()
    })
    expect(localStorage.getItem('mao_token')).toBeNull()

    // Also clears on mao:unauthorized event
    localStorage.setItem('mao_token', 'tok-2')
    act(() => {
      window.dispatchEvent(new CustomEvent('mao:unauthorized'))
    })
    expect(result.current.token).toBeNull()
  })
})
