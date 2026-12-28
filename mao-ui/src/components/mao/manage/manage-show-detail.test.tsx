import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { ManageShowDetail } from './manage-show-detail'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    Link: ({ children, ...rest }: any) => <a href="#" {...rest}>{children}</a>,
  }
})

const mockSyncMutate = vi.fn()
const mockDeleteMutate = vi.fn()

vi.mock('../../../api/generated/hooks/useGetShowById', () => ({
  getShowByIdQueryKey: ({ path }: any) => [{ url: '/api/shows/:id', path }],
  useGetShowById: () => ({
    data: {
      id: 42,
      name: 'Attack on Titan',
      overview: 'Humanity fights Titans.',
      first_air_date: '2013-04-07',
      status: 'Ended',
      vote_average: 8.7,
      number_of_seasons: 1,
      number_of_episodes: 1,
      genres: ['Animation', 'Action'],
      images: {},
      seasons: [{ id: 1, season_number: 1, name: 'Season 1', episode_count: 1 }],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}))

vi.mock('../../../api/generated/hooks/useGetShowSeason', () => ({
  getShowSeasonQueryKey: ({ path }: any) => [{ url: '/api/shows/:id/seasons/:seasonNumber', path }],
  useGetShowSeason: () => ({
    data: {
      id: 1,
      show_id: 42,
      season_number: 1,
      name: 'Season 1',
      episodes: [
        {
          id: 101,
          episode_number: 1,
          name: 'To You, in 2000 Years',
          air_date: '2013-04-07',
          media_files: [{ id: 501, file_path: '/media/aot/s01e01.mkv', file_size: 1024 * 1024 }],
        },
      ],
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('../../../api/generated/hooks/useSyncShowById', () => ({
  useSyncShowById: () => ({ mutate: mockSyncMutate, isPending: false }),
}))

vi.mock('../../../api/generated/hooks/useDeleteShowById', () => ({
  useDeleteShowById: () => ({ mutate: mockDeleteMutate, isPending: false }),
}))

describe('ManageShowDetail', () => {
  it('renders show metadata, episodes, sync, and delete confirmation', () => {
    const qc = new QueryClient()
    const onBack = vi.fn()

    render(
      <QueryClientProvider client={qc}>
        <ManageShowDetail showId={42} onBack={onBack} />
      </QueryClientProvider>
    )

    expect(screen.getByText('Attack on Titan')).toBeInTheDocument()
    expect(screen.getByText(/To You, in 2000 Years/)).toBeInTheDocument()
    expect(screen.getByText('/media/aot/s01e01.mkv')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /back to library/i }))
    expect(onBack).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /sync from tmdb/i }))
    expect(mockSyncMutate).toHaveBeenCalledWith({ path: { id: 42 } })

    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }))
    fireEvent.click(screen.getByRole('button', { name: /delete show/i }))
    expect(mockDeleteMutate).toHaveBeenCalledWith({ path: { id: 42 } })
  })
})
