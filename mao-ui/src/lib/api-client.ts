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

  const response = await fetch(fullUrl, {
    method: method.toUpperCase(),
    headers: {
      'Content-Type': 'application/json',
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
    throw err
  }

  return response.json() as Promise<TData>
}

export default customFetch
