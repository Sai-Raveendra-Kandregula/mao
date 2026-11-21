import { createContext, useContext } from 'react'
import type { useGetMovieById } from '../api/generated/hooks/useGetMovieById'
import type { GetMovieByIdStatus200 } from '../api/generated/types/GetMovieById'

export type TitleContextType = {
  movieInfo: ReturnType<typeof useGetMovieById<GetMovieByIdStatus200>>
}

export const TitleContext = createContext<TitleContextType | null>(null)

export function useTitleContext() {
  const ctx = useContext(TitleContext)

  if (ctx === null) {
    throw Error('useTitleContext must be called from within TitleContext.Provider')
  }

  return ctx
}
