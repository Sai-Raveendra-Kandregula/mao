import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { MatchMediaDialog } from './match-media-dialog'

const matchMutate = vi.fn()

vi.mock('../../../api/generated/hooks/useSearchTmdbMovies', () => ({
  useSearchTmdbMovies: () => ({
    data: [
      { id: 157336, title: 'Interstellar', release_date: '2014-11-05', overview: 'Space travel.' },
    ],
    isLoading: false,
    isFetching: false,
  }),
}))

let matchOpts: any
vi.mock('../../../api/generated/hooks/useMatchMediaFile', () => ({
  useMatchMediaFile: (opts: any) => {
    matchOpts = opts
    return {
      mutate: matchMutate,
      isPending: false,
    }
  },
}))

describe('MatchMediaDialog', () => {
  it('renders TMDB results and links selected movie', () => {
    matchMutate.mockReset()
    const onClose = vi.fn()
    const onMatched = vi.fn()

    render(
      <MatchMediaDialog
        file={{ id: 55, file_name: 'interstellar.mkv' } as any}
        initialTitle="Interstellar"
        initialYear="2014"
        onClose={onClose}
        onMatched={onMatched}
      />
    )

    expect(screen.getByText('Interstellar')).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText(/Movie title/i), { target: { value: 'Dune' } })
    fireEvent.submit(screen.getByPlaceholderText(/Movie title/i).closest('form')!)

    fireEvent.click(screen.getByRole('button', { name: /link movie/i }))
    expect(matchMutate).toHaveBeenCalledWith({
      path: { id: 55 },
      body: { movie_id: 157336 },
    })
    matchOpts?.mutation?.onSuccess?.({}, { body: { movie_id: 157336 } })
    matchOpts?.mutation?.onError?.(new Error('Match failed'))

    fireEvent.click(screen.getByRole('button', { name: /close/i }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
