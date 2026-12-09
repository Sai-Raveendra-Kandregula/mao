import type { Options, Unwrappable, RequestResult } from '../.kubb/client'
import type { GetRecommendedMoviesOptions, GetRecommendedMoviesResponses } from '../types/GetRecommendedMovies'
import { client, withUnwrap, resolveThrowOnError } from '../.kubb/client'

export function getRecommendedMovies<ThrowOnError extends boolean = true>(
  options: Options<GetRecommendedMoviesOptions, ThrowOnError> = {}
): Unwrappable<RequestResult<GetRecommendedMoviesResponses, ThrowOnError>> {
  const { client: apiClient = client, ...config } = options

  return withUnwrap(
    apiClient<GetRecommendedMoviesResponses, ThrowOnError>({
      method: 'GET',
      url: '/api/movies/recommended',
      ...config,
      throwOnError: resolveThrowOnError(config.throwOnError, true),
    })
  )
}
