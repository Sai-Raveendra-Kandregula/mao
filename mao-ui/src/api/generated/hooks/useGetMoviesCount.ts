import type { RequestConfig, ResponseErrorConfig } from '../.kubb/client'
import type {
  GetMoviesCountOptions,
  GetMoviesCountStatus200,
  GetMoviesCountStatus500,
} from '../types/GetMoviesCount'
import type { QueryKey, QueryClient, QueryObserverOptions, UseQueryResult } from '@tanstack/react-query'
import { getMoviesCount } from '../clients/getMoviesCount'
import { queryOptions, useQuery } from '@tanstack/react-query'

export const getMoviesCountQueryKey = ({ query }: Omit<GetMoviesCountOptions, 'headers'> = {}) =>
  [{ url: '/api/movies/count' }, ...(query ? [query] : [])] as const

type GetMoviesCountQueryKey = ReturnType<typeof getMoviesCountQueryKey>

export function getMoviesCountQueryOptions(
  { query }: GetMoviesCountOptions = {},
  config: Partial<Omit<RequestConfig, 'path' | 'query' | 'body' | 'headers' | 'cookies' | 'url' | 'throwOnError'>> = {}
) {
  const queryKey = getMoviesCountQueryKey({ query })
  return queryOptions<
    GetMoviesCountStatus200,
    ResponseErrorConfig<GetMoviesCountStatus500>,
    GetMoviesCountStatus200,
    typeof queryKey
  >({
    queryKey,
    queryFn: async ({ signal }) => {
      return getMoviesCount({ ...config, query, signal: config.signal ?? signal, throwOnError: true }).unwrap()
    },
  })
}

export function useGetMoviesCount<
  TData = GetMoviesCountStatus200,
  TQueryData = GetMoviesCountStatus200,
  TQueryKey extends QueryKey = GetMoviesCountQueryKey,
>(
  { query }: { query?: GetMoviesCountOptions['query'] } = {},
  options: {
    query?: Partial<
      QueryObserverOptions<
        GetMoviesCountStatus200,
        ResponseErrorConfig<GetMoviesCountStatus500>,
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
  const queryKey = resolvedOptions?.queryKey ?? getMoviesCountQueryKey({ query })

  const queryResult = useQuery(
    {
      ...getMoviesCountQueryOptions({ query }, config),
      ...resolvedOptions,
      queryKey,
    } as unknown as QueryObserverOptions,
    queryClient
  ) as UseQueryResult<TData, ResponseErrorConfig<GetMoviesCountStatus500>> & { queryKey: TQueryKey }

  queryResult.queryKey = queryKey as TQueryKey

  return queryResult
}
