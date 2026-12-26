import { dispatchMaoEvent } from "./events"

export async function customFetch<TData, TVariables = unknown>(
  config: {
    url: string
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'get' | 'post' | 'put' | 'delete' | 'patch'
    params?: Record<string, any>
    data?: TVariables
    headers?: HeadersInit
    signal?: AbortSignal
  }
): Promise<TData> {
  const { url, method, params, data, headers, signal } = config

  let fullUrl = url
  if (params) {
    const searchParams = new URLSearchParams()
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        searchParams.append(key, String(value))
      }
    })
    const queryString = searchParams.toString()
    if (queryString) {
      fullUrl += (fullUrl.includes('?') ? '&' : '?') + queryString
    }
  }

  const token = typeof window !== 'undefined' ? localStorage.getItem('mao_token') : null
  const authHeaders: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}

  const response = await fetch(fullUrl, {
    method: method.toUpperCase(),
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...headers,
    },
    body: data ? JSON.stringify(data) : undefined,
    signal,
  })

  if (!response.ok) {
    let errorData
    try {
      errorData = await response.json()
    } catch {
      errorData = { error: response.statusText }
    }
    const err = new Error(errorData?.error || response.statusText) as Error & { status: number; data: any }
    err.status = response.status
    err.data = errorData

    if (response.status === 401 && !url.includes('/api/auth/login') && !url.includes('/verify-pin')) {
      if (typeof window !== 'undefined') {
        dispatchMaoEvent('mao:unauthorized', undefined)
      }
    }

    throw err
  }

  return response.json() as Promise<TData>
}

export default customFetch
