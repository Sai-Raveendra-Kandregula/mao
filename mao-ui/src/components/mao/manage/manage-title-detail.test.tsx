import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { ManageTitleDetail } from './manage-title-detail'

const syncMutate = vi.fn()
const unmatchMutate = vi.fn()
const redetectMutate = vi.fn()
const updateCreditsMutate = vi.fn()
const updateLabelMutate = vi.fn()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    Link: ({ children, ...rest }: any) => <a href="#" {...rest}>{children}</a>,
  }
})

let mockMovieState: any = {
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
  data: {
    id: 42,
    title: 'Interstellar',
    original_title: 'Interstellar (2014)',
    tagline: 'Mankind was born on Earth.',
    certification: 'PG-13',
    vote_average: 8.7,
    release_date: '2014-11-05',
    runtime: 169,
    overview: 'Space exploration.',
    genres: [{ id: 1, name: 'Sci-Fi' }],
    collections: [{ id: 2, name: 'Nolan Collection' }],
    images: { poster_url: '/p/42.jpg' },
    media_files: [
      {
        id: 7,
        file_name: 'interstellar.mkv',
        file_path: '/movies/interstellar.mkv',
        file_size: 10_000_000_000,
        duration_seconds: 10140,
        resolution_label: '4K',
        hdr_format: 'Dolby Vision',
        extension: '.mkv',
        video_codec: 'HEVC',
        audio_channels: '7.1',
        audio_codec: [{ id: 1, language: 'en', codec: 'DTS-HD MA', channels: '5.1' }],
        subtitle_tracks: [{ id: 2, language: 'en', format: 'srt' }],
        chapters: [{ index: 1, title: 'Intro', start_seconds: 0, end_seconds: 60 }],
      },
    ],
  },
}

vi.mock('../../../api/generated/hooks/useGetMovieById', () => ({
  getMovieByIdQueryKey: ({ path }: any) => ['movie', path.id],
  useGetMovieById: () => mockMovieState,
}))

vi.mock('../../../api/generated/hooks/useGetMediaFileCredits', () => ({
  getMediaFileCreditsQueryKey: ({ path }: any) => ['credits', path.id],
  useGetMediaFileCredits: () => ({
    data: {
      credits_start_seconds: 9400,
      credits_end_seconds: null,
      credits_source: 'introdb',
    },
  }),
}))

let syncOpts: any
let unmatchOpts: any
let redetectOpts: any
let updateCreditsOpts: any
let updateLabelOpts: any

vi.mock('../../../api/generated/hooks/useSyncMovieById', () => ({
  useSyncMovieById: (opts: any) => {
    syncOpts = opts
    return { mutate: syncMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useUnmatchMediaFile', () => ({
  useUnmatchMediaFile: (opts: any) => {
    unmatchOpts = opts
    return { mutate: unmatchMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useRedetectMediaFileCredits', () => ({
  useRedetectMediaFileCredits: (opts: any) => {
    redetectOpts = opts
    return { mutate: redetectMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useUpdateMediaFileCredits', () => ({
  useUpdateMediaFileCredits: (opts: any) => {
    updateCreditsOpts = opts
    return { mutate: updateCreditsMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useUpdateMediaFileLabel', () => ({
  useUpdateMediaFileLabel: (opts: any) => {
    updateLabelOpts = opts
    return { mutate: updateLabelMutate, isPending: false }
  },
}))

vi.mock('./match-media-dialog', () => ({
  MatchMediaDialog: ({ onMatched, onClose }: any) => (
    <div data-testid="relink-dialog">
      <button type="button" onClick={() => onMatched?.(999)}>RelinkConfirm</button>
      <button type="button" onClick={onClose}>RelinkClose</button>
    </div>
  ),
}))

describe('ManageTitleDetail', () => {
  it('renders title details, media file row, credits info, and handles back/sync/redetect/label/credits edit', () => {
    syncMutate.mockReset()
    redetectMutate.mockReset()
    updateCreditsMutate.mockReset()
    updateLabelMutate.mockReset()
    const onBack = vi.fn()
    const qc = new QueryClient()

    render(
      <QueryClientProvider client={qc}>
        <ManageTitleDetail titleId={42} onBack={onBack} />
      </QueryClientProvider>
    )

    expect(screen.getByText('Interstellar')).toBeInTheDocument()
    expect(screen.getByText('interstellar.mkv')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /back/i }))
    expect(onBack).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /sync/i }))
    expect(syncMutate).toHaveBeenCalledWith({ path: { id: 42 } })

    fireEvent.click(screen.getByRole('button', { name: /re-detect/i }))
    expect(redetectMutate).toHaveBeenCalledWith({ path: { id: 7 } })

    fireEvent.click(screen.getByRole('button', { name: /set label/i }))
    fireEvent.change(screen.getByPlaceholderText(/Theatrical Cut/i), { target: { value: 'IMAX' } })
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }))
    expect(updateLabelMutate).toHaveBeenCalledWith({
      path: { id: 7 },
      body: { label: 'IMAX' },
    })

    fireEvent.click(screen.getByRole('button', { name: /^edit credits$/i }))
    const saveButtons = screen.getAllByRole('button', { name: /^save$/i })
    fireEvent.click(saveButtons[saveButtons.length - 1])
    expect(updateCreditsMutate).toHaveBeenCalledWith({
      path: { id: 7 },
      body: { segment_type: 'credits', credits_start_seconds: 9400, credits_end_seconds: null },
    })

    // Unlink & Relink TMDB + mutation onSuccess callbacks
    fireEvent.click(screen.getByRole('button', { name: /^unlink$/i }))
    const unlinkButtons = screen.getAllByRole('button', { name: /^unlink$/i })
    fireEvent.click(unlinkButtons[unlinkButtons.length - 1])
    expect(unmatchMutate).toHaveBeenCalledWith({ path: { id: 7 } }, expect.any(Object))
    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }))
    unmatchOpts?.mutation?.onSuccess?.()
    syncOpts?.mutation?.onSuccess?.()
    redetectOpts?.mutation?.onSuccess?.()
    updateCreditsOpts?.mutation?.onSuccess?.()
    updateLabelOpts?.mutation?.onSuccess?.()

    fireEvent.click(screen.getByRole('button', { name: /relink tmdb/i }))
    fireEvent.click(screen.getByText('RelinkConfirm'))
    fireEvent.click(screen.getByRole('button', { name: /relink tmdb/i }))
    fireEvent.click(screen.getByText('RelinkClose'))
  })

  it('renders loading and error states cleanly', () => {
    const qc = new QueryClient()
    const orig = mockMovieState
    mockMovieState = { isLoading: true, isError: false, data: undefined, refetch: vi.fn() }
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <ManageTitleDetail titleId={42} onBack={vi.fn()} />
      </QueryClientProvider>
    )
    expect(screen.getByRole('button', { name: /back/i })).toBeInTheDocument()

    mockMovieState = { isLoading: false, isError: true, data: undefined, refetch: vi.fn() }
    rerender(
      <QueryClientProvider client={qc}>
        <ManageTitleDetail titleId={42} onBack={vi.fn()} />
      </QueryClientProvider>
    )
    expect(screen.getByText(/Failed to load title #42/i)).toBeInTheDocument()
    mockMovieState = orig
  })
})
