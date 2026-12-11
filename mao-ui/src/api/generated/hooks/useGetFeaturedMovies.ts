import type { RequestConfig, ResponseErrorConfig } from '../.kubb/client'
import type {
  GetFeaturedMoviesOptions,
  GetFeaturedMoviesStatus200,
  GetFeaturedMoviesStatus500,
} from '../types/GetFeaturedMovies'
import type { QueryKey, QueryClient, QueryObserverOptions, UseQueryResult } from '@tanstack/react-query'
import { getFeaturedMovies } from '../clients/getFeaturedMovies'
import { queryOptions, useQuery } from '@tanstack/react-query'

export const getFeaturedMoviesQueryKey = ({ query }: Omit<GetFeaturedMoviesOptions, 'headers'> = {}) =>
  [{ url: '/api/movies/featured' }, ...(query ? [query] : [])] as const

type GetFeaturedMoviesQueryKey = ReturnType<typeof getFeaturedMoviesQueryKey>

export function getFeaturedMoviesQueryOptions(
  { query }: GetFeaturedMoviesOptions = {},
  config: Partial<Omit<RequestConfig, 'path' | 'query' | 'body' | 'headers' | 'cookies' | 'url' | 'throwOnError'>> = {}
) {
  const queryKey = getFeaturedMoviesQueryKey({ query })
  return queryOptions<
    GetFeaturedMoviesStatus200,
    ResponseErrorConfig<GetFeaturedMoviesStatus500>,
    GetFeaturedMoviesStatus200,
    typeof queryKey
  >({
    queryKey,
    queryFn: async ({ signal }) => {
      return getFeaturedMovies({ ...config, query, signal: config.signal ?? signal, throwOnError: true }).unwrap()
    },
  })
}

export function useGetFeaturedMovies<
  TData = GetFeaturedMoviesStatus200,
  TQueryData = GetFeaturedMoviesStatus200,
  TQueryKey extends QueryKey = GetFeaturedMoviesQueryKey,
>(
  { query }: { query?: GetFeaturedMoviesOptions['query'] } = {},
  options: {
    query?: Partial<
      QueryObserverOptions<
        GetFeaturedMoviesStatus200,
        ResponseErrorConfig<GetFeaturedMoviesStatus500>,
        TData,
        TQueryData,
        TQueryKey
      >
    > & { client?: QueryClient }
    client?: Partial<Omit<RequestConfig, 'path' | 'query' | 'body' | 'headers' | 'cookies' | 'url' | 'throwOnError'>>
  } = {}
) {
  const { query: queryConfig = {}, client: config = {} } = options ?? {}
  const { client: queryClient, ...resolvedOptions } = queryConfig
  const queryKey = resolvedOptions?.queryKey ?? getFeaturedMoviesQueryKey({ query })

  const queryResult = useQuery(
    {
      ...getFeaturedMoviesQueryOptions({ query }, config),
      ...resolvedOptions,
      queryKey,
    } as unknown as QueryObserverOptions,
    queryClient
  ) as UseQueryResult<TData, ResponseErrorConfig<GetFeaturedMoviesStatus500>> & { queryKey: TQueryKey }

  queryResult.queryKey = queryKey as TQueryKey

  return queryResult
}
