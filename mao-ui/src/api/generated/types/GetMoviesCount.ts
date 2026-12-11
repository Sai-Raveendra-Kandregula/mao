import type { ErrorResponse } from './ErrorResponse'

export type GetMoviesCountQuery = {
  query?: string;
  genre?: string[];
};

export type MoviesCountResponse = {
  total: number;
};

export type GetMoviesCountStatus200 = MoviesCountResponse;
export type GetMoviesCountStatus500 = ErrorResponse;

export type GetMoviesCountOptions = {
  body?: never;
  path?: never;
  query?: GetMoviesCountQuery;
  headers?: never;
};

export type GetMoviesCountResponses = {
  '200': GetMoviesCountStatus200;
  '500': GetMoviesCountStatus500;
};
