import { createContext, useContext, useEffect, useState, useCallback, useMemo, type ReactNode } from 'react'
import type { UserItem } from '../api/generated/types/UserItem'
import type { ProfileItem } from '../api/generated/types/ProfileItem'
import { useGetAuthStatus, getAuthStatusQueryKey } from '../api/generated/hooks/useGetAuthStatus'
import { getAuthMe } from '../api/generated/clients/getAuthMe'
import { logout as apiLogout } from '../api/generated/clients/logout'
import { client } from '../api/generated/.kubb/client'
import { queryClient } from '../router'

interface AuthContextType {
  isSetup: boolean | undefined
  isCheckingSetup: boolean
  token: string | null
  user: UserItem | null
  activeProfile: ProfileItem | null
  login: (token: string, user: UserItem) => Promise<void>
  logout: () => Promise<void>
  selectProfile: (profile: ProfileItem) => void
  clearActiveProfile: () => void
  refreshMe: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

const TOKEN_KEY = 'mao_token'
const USER_KEY = 'mao_user'
const PROFILE_KEY = 'mao_active_profile'

// Attach bearer token to all Kubb client requests
client.interceptors.request.use(async (req) => {
  const token = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null
  if (token) {
    req.headers = {
      ...req.headers,
      Authorization: `Bearer ${token}`,
    }
  }
  return req
})

client.interceptors.error.use(async (err: any) => {
  if (err?.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mao:unauthorized'))
  }
  return err
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data: statusData, isLoading: isCheckingSetup } = useGetAuthStatus()

  const [token, setToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    return localStorage.getItem(TOKEN_KEY)
  })

  const [user, setUser] = useState<UserItem | null>(() => {
    if (typeof window === 'undefined') return null
    const stored = localStorage.getItem(USER_KEY)
    if (stored) {
      try {
        return JSON.parse(stored)
      } catch (_) {
        return null
      }
    }
    return null
  })

  const [activeProfile, setActiveProfileState] = useState<ProfileItem | null>(() => {
    if (typeof window === 'undefined') return null
    const stored = localStorage.getItem(PROFILE_KEY)
    if (stored) {
      try {
        return JSON.parse(stored)
      } catch (_) {
        return null
      }
    }
    return null
  })

  const refreshMe = useCallback(async () => {
    const currentToken = localStorage.getItem(TOKEN_KEY)
    if (!currentToken) {
      setUser(null)
      setActiveProfileState(null)
      return
    }

    try {
      const res = await getAuthMe()
      const me = res.data
      setUser(me.user)
      localStorage.setItem(USER_KEY, JSON.stringify(me.user))

      if (me.active_profile) {
        setActiveProfileState(me.active_profile)
        localStorage.setItem(PROFILE_KEY, JSON.stringify(me.active_profile))
      } else {
        // If server says no active profile, clear local state
        setActiveProfileState(null)
        localStorage.removeItem(PROFILE_KEY)
      }
    } catch (err: any) {
      if (err?.status === 401) {
        setToken(null)
        setUser(null)
        setActiveProfileState(null)
        localStorage.removeItem(TOKEN_KEY)
        localStorage.removeItem(USER_KEY)
        localStorage.removeItem(PROFILE_KEY)
      }
    }
  }, [])

  useEffect(() => {
    if (token) {
      refreshMe()
    }
  }, [token, refreshMe])

  useEffect(() => {
    const handleUnauthorized = () => {
      setToken(null)
      setUser(null)
      setActiveProfileState(null)
      localStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem(USER_KEY)
      localStorage.removeItem(PROFILE_KEY)
    }

    window.addEventListener('mao:unauthorized', handleUnauthorized)
    return () => window.removeEventListener('mao:unauthorized', handleUnauthorized)
  }, [])

  const login = useCallback(async (newToken: string, newUser: UserItem) => {
    localStorage.setItem(TOKEN_KEY, newToken)
    localStorage.setItem(USER_KEY, JSON.stringify(newUser))
    setToken(newToken)
    setUser(newUser)

    queryClient.setQueryData(getAuthStatusQueryKey(), (prev: any) => ({
      ...prev,
      is_setup: true,
    }))

    try {
      const res = await getAuthMe()
      if (res.data?.active_profile) {
        setActiveProfileState(res.data.active_profile)
        localStorage.setItem(PROFILE_KEY, JSON.stringify(res.data.active_profile))
      }
    } catch (_) {}

    queryClient.invalidateQueries({ queryKey: getAuthStatusQueryKey() })
  }, [])

  const logout = useCallback(async () => {
    try {
      await apiLogout()
    } catch (_) {}
    setToken(null)
    setUser(null)
    setActiveProfileState(null)
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    localStorage.removeItem(PROFILE_KEY)
  }, [])

  const selectProfile = useCallback((profile: ProfileItem) => {
    setActiveProfileState(profile)
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
  }, [])

  const clearActiveProfile = useCallback(() => {
    setActiveProfileState(null)
    localStorage.removeItem(PROFILE_KEY)
  }, [])

  const value = useMemo(
    () => ({
      isSetup: statusData?.is_setup,
      isCheckingSetup,
      token,
      user,
      activeProfile,
      login,
      logout,
      selectProfile,
      clearActiveProfile,
      refreshMe,
    }),
    [
      statusData?.is_setup,
      isCheckingSetup,
      token,
      user,
      activeProfile,
      login,
      logout,
      selectProfile,
      clearActiveProfile,
      refreshMe,
    ]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext)
  if (!context) {
    const token = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null
    let user: UserItem | null = null
    let activeProfile: ProfileItem | null = null
    try {
      const u = typeof window !== 'undefined' ? localStorage.getItem(USER_KEY) : null
      if (u) user = JSON.parse(u)
      const p = typeof window !== 'undefined' ? localStorage.getItem(PROFILE_KEY) : null
      if (p) activeProfile = JSON.parse(p)
    } catch { }

    return {
      isSetup: true,
      isCheckingSetup: false,
      token,
      user,
      activeProfile,
      login: async () => { },
      logout: async () => { },
      selectProfile: () => { },
      clearActiveProfile: () => { },
      refreshMe: async () => { },
    }
  }
  return context
}
