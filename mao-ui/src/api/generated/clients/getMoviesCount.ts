import type { Options, Unwrappable, RequestResult } from '../.kubb/client'
import type { GetMoviesCountOptions, GetMoviesCountResponses } from '../types/GetMoviesCount'
import { client, withUnwrap, resolveThrowOnError } from '../.kubb/client'

export function getMoviesCount<ThrowOnError extends boolean = true>(
  options: Options<GetMoviesCountOptions, ThrowOnError> = {}
): Unwrappable<RequestResult<GetMoviesCountResponses, ThrowOnError>> {
  const { client: apiClient = client, ...config } = options

  return withUnwrap(
    apiClient<GetMoviesCountResponses, ThrowOnError>({
      method: 'GET',
      url: '/api/movies/count',
      ...config,
      throwOnError: resolveThrowOnError(config.throwOnError, true),
    })
  )
}
