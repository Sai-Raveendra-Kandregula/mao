import type { MovieSummary } from './MovieSummary'

export type RecommendedMoviesResponse = {
  recommended: MovieSummary[];
  watch_again: MovieSummary[];
};
