import type { ErrorResponse } from './ErrorResponse'
import type { RecommendedMoviesResponse } from './RecommendedMoviesResponse'

export type GetRecommendedMoviesQuery = {
  limit?: number;
};

export type GetRecommendedMoviesStatus200 = RecommendedMoviesResponse;

export type GetRecommendedMoviesStatus500 = ErrorResponse;

export type GetRecommendedMoviesOptions = {
  body?: never;
  path?: never;
  query?: GetRecommendedMoviesQuery;
  headers?: never;
};

export type GetRecommendedMoviesResponses = {
  '200': GetRecommendedMoviesStatus200;
  '500': GetRecommendedMoviesStatus500;
};

export type GetRecommendedMoviesResponse = GetRecommendedMoviesStatus200;
