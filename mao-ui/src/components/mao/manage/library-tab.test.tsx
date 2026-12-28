import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { LibraryTab } from './library-tab'

const mockNavigate = vi.fn()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    createLink: (Comp: any) => ({ to: _to, search: _s, preload: _p, ...rest }: any) => (
      <Comp href="#" {...rest} />
    ),
    Link: ({ children, ...rest }: any) => <a href="#" {...rest}>{children}</a>,
  }
})

vi.mock('../../../api/generated/hooks/useGetMovieFilters', () => ({
  useGetMovieFilters: () => ({
    data: {
      genres: ['Action', 'Sci-Fi'],
      decades: ['2020s'],
      containers: ['mkv'],
      resolutions: ['4K'],
      hdr_formats: ['HDR10'],
      video_codecs: ['HEVC'],
      audio_formats: ['EAC3'],
      audio_channels: ['5.1'],
      audio_languages: ['en'],
      subtitle_languages: ['en'],
    },
  }),
}))

let mockMoviesState: any = {
  data: {
    pages: [
      [
        { id: 1, title: 'Tenet', images: {} },
      ],
    ],
  },
  isLoading: false,
  isError: false,
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: vi.fn(),
  refetch: vi.fn(),
}

vi.mock('../../../api/generated/hooks/useGetMoviesInfinite', () => ({
  useGetMoviesInfinite: () => mockMoviesState,
}))

let mockShowsState: any = {
  data: [
    {
      id: 42,
      name: 'Attack on Titan',
      overview: 'Titans vs humanity',
      first_air_date: '2013-04-07',
      vote_average: 8.7,
      images: {},
    },
  ],
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
}

vi.mock('../../../api/generated/hooks/useGetShows', () => ({
  useGetShows: () => mockShowsState,
}))

vi.mock('../../../api/generated/hooks/useGetMovieById', () => ({
  getMovieByIdQueryOptions: ({ path }: any) => ({
    queryKey: [{ url: '/api/movies/:id', path }],
    queryFn: () => Promise.resolve({ id: path.id, title: 'Tenet' }),
  }),
}))

describe('LibraryTab', () => {
  it('renders filter sidebar, search input, movie grid, and updates filters', () => {
    const qc = new QueryClient()
    const onUpdateFilters = vi.fn()

    render(
      <QueryClientProvider client={qc}>
        <LibraryTab
          filters={{
            sort: 'title_asc',
            q: 'tenet',
            genre: ['Action'],
            has_chapters: true,
            has_credits: false,
            has_subs: true,
            multi_audio: true,
            multiple_files: false,
            dolby_vision: true,
            watch_status: 'in_progress',
            decade: ['2020s'],
            min_rating: 7,
          }}
          onUpdateFilters={onUpdateFilters}
          onGoToLibraries={vi.fn()}
        />
      </QueryClientProvider>
    )

    expect(screen.getByText('Tenet')).toBeInTheDocument()
    expect(screen.getByText('Sci-Fi')).toBeInTheDocument()
    expect(screen.getByText('Has Chapters')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Sci-Fi'))
    expect(onUpdateFilters).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /^reset$/i }))
    expect(onUpdateFilters).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /^watched$/i }))
    expect(onUpdateFilters).toHaveBeenCalled()

    // Toggle remaining feature & facet filters + search input
    fireEvent.click(screen.getByText('Has Chapters'))
    fireEvent.click(screen.getByText('No Credits Timestamps'))
    fireEvent.click(screen.getByText('Has Subtitles'))
    fireEvent.click(screen.getAllByText('Multi-Audio')[0])
    fireEvent.click(screen.getByText('Multiple Files'))
    fireEvent.click(screen.getAllByText('Dolby Vision')[0])
    fireEvent.click(screen.getByText('2020s'))
    fireEvent.click(screen.getByText('4K'))
    fireEvent.click(screen.getByText('HDR10'))
    fireEvent.click(screen.getByText('HEVC'))
    fireEvent.click(screen.getByText('EAC3'))
    fireEvent.click(screen.getByText('5.1'))
    screen.getAllByRole('button', { name: '×' }).forEach((btn) => fireEvent.click(btn))

    const searchInput = screen.getByPlaceholderText(/Filter titles/i)
    fireEvent.change(searchInput, { target: { value: 'inception' } })
    expect(onUpdateFilters).toHaveBeenCalled()
  })

  it('renders loading, error, and empty states', () => {
    const qc = new QueryClient()
    const orig = mockMoviesState
    mockMoviesState = { ...orig, isLoading: true, data: undefined }
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <LibraryTab filters={{}} onUpdateFilters={vi.fn()} onGoToLibraries={vi.fn()} />
      </QueryClientProvider>
    )
    expect(screen.getByPlaceholderText(/Filter titles/i)).toBeInTheDocument()

    mockMoviesState = { ...orig, isError: true, data: undefined }
    rerender(
      <QueryClientProvider client={qc}>
        <LibraryTab filters={{}} onUpdateFilters={vi.fn()} onGoToLibraries={vi.fn()} />
      </QueryClientProvider>
    )
    expect(screen.getByText(/Failed to load/i)).toBeInTheDocument()

    mockMoviesState = { ...orig, data: { pages: [[]] } }
    rerender(
      <QueryClientProvider client={qc}>
        <LibraryTab filters={{}} onUpdateFilters={vi.fn()} onGoToLibraries={vi.fn()} />
      </QueryClientProvider>
    )
    expect(screen.queryByText('Tenet')).not.toBeInTheDocument()
    mockMoviesState = orig
  })

  it('calls onSelectMovie instead of opening movie page when a movie card is clicked', () => {
    mockNavigate.mockClear()
    const qc = new QueryClient()
    const onSelectMovie = vi.fn()

    render(
      <QueryClientProvider client={qc}>
        <LibraryTab
          filters={{}}
          onUpdateFilters={vi.fn()}
          onSelectMovie={onSelectMovie}
        />
      </QueryClientProvider>
    )

    fireEvent.click(screen.getByText('Tenet'))
    expect(onSelectMovie).toHaveBeenCalledWith(1)
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('renders shows in LibraryTab, filters them, and calls onSelectShow on click', () => {
    const qc = new QueryClient()
    const onSelectShow = vi.fn()

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <LibraryTab
          filters={{}}
          onUpdateFilters={vi.fn()}
          onSelectShow={onSelectShow}
        />
      </QueryClientProvider>
    )

    expect(screen.getByText('Attack on Titan')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Attack on Titan'))
    expect(onSelectShow).toHaveBeenCalledWith(42)

    // Search filter keeps matching show
    rerender(
      <QueryClientProvider client={qc}>
        <LibraryTab
          filters={{ q: 'titan' }}
          onUpdateFilters={vi.fn()}
          onSelectShow={onSelectShow}
        />
      </QueryClientProvider>
    )
    expect(screen.getByText('Attack on Titan')).toBeInTheDocument()

    // Non-matching search hides show
    rerender(
      <QueryClientProvider client={qc}>
        <LibraryTab
          filters={{ q: 'no-such-show' }}
          onUpdateFilters={vi.fn()}
          onSelectShow={onSelectShow}
        />
      </QueryClientProvider>
    )
    expect(screen.queryByText('Attack on Titan')).not.toBeInTheDocument()

    // Movie-only technical filter hides shows
    rerender(
      <QueryClientProvider client={qc}>
        <LibraryTab
          filters={{ hdr: ['HDR10'] }}
          onUpdateFilters={vi.fn()}
          onSelectShow={onSelectShow}
        />
      </QueryClientProvider>
    )
    expect(screen.queryByText('Attack on Titan')).not.toBeInTheDocument()
  })
})
