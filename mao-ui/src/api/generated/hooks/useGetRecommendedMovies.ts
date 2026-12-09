import type { RequestConfig, ResponseErrorConfig } from '../.kubb/client'
import type {
  GetRecommendedMoviesOptions,
  GetRecommendedMoviesStatus200,
  GetRecommendedMoviesStatus500,
} from '../types/GetRecommendedMovies'
import type { QueryKey, QueryClient, QueryObserverOptions, UseQueryResult } from '@tanstack/react-query'
import { getRecommendedMovies } from '../clients/getRecommendedMovies'
import { queryOptions, useQuery } from '@tanstack/react-query'

export const getRecommendedMoviesQueryKey = ({ query }: Omit<GetRecommendedMoviesOptions, 'headers'> = {}) =>
  [{ url: '/api/movies/recommended' }, ...(query ? [query] : [])] as const

type GetRecommendedMoviesQueryKey = ReturnType<typeof getRecommendedMoviesQueryKey>

export function getRecommendedMoviesQueryOptions(
  { query }: GetRecommendedMoviesOptions = {},
  config: Partial<Omit<RequestConfig, 'path' | 'query' | 'body' | 'headers' | 'cookies' | 'url' | 'throwOnError'>> = {}
) {
  const queryKey = getRecommendedMoviesQueryKey({ query })
  return queryOptions<
    GetRecommendedMoviesStatus200,
    ResponseErrorConfig<GetRecommendedMoviesStatus500>,
    GetRecommendedMoviesStatus200,
    typeof queryKey
  >({
    queryKey,
    queryFn: async ({ signal }) => {
      return getRecommendedMovies({ ...config, query, signal: config.signal ?? signal, throwOnError: true }).unwrap()
    },
  })
}

export function useGetRecommendedMovies<
  TData = GetRecommendedMoviesStatus200,
  TQueryData = GetRecommendedMoviesStatus200,
  TQueryKey extends QueryKey = GetRecommendedMoviesQueryKey,
>(
  { query }: { query?: GetRecommendedMoviesOptions['query'] | (() => GetRecommendedMoviesOptions['query']) } = {},
  options: {
    query?: Partial<
      QueryObserverOptions<
        GetRecommendedMoviesStatus200,
        ResponseErrorConfig<GetRecommendedMoviesStatus500>,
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
  const resolvedParams = { query: typeof query === 'function' ? query() : query }
  const queryKey = resolvedOptions?.queryKey ?? getRecommendedMoviesQueryKey(resolvedParams)

  const queryResult = useQuery(
    {
      ...getRecommendedMoviesQueryOptions(resolvedParams, config),
      ...resolvedOptions,
      queryKey,
    } as unknown as QueryObserverOptions,
    queryClient
  ) as UseQueryResult<TData, ResponseErrorConfig<GetRecommendedMoviesStatus500>> & { queryKey: TQueryKey }

  queryResult.queryKey = queryKey as TQueryKey

  return queryResult
}
