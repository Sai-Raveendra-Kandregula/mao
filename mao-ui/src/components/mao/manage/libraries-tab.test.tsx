import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { LibrariesTab } from './libraries-tab'

const triggerScanMutate = vi.fn()
const createLibraryMutate = vi.fn()
const deleteLibraryMutate = vi.fn()

let triggerScanOpts: any
let createLibOpts: any
let deleteLibOpts: any

vi.mock('../../../api/generated/hooks/useTriggerLibraryScan', () => ({
  useTriggerLibraryScan: (opts: any) => {
    triggerScanOpts = opts
    return { mutate: triggerScanMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useGetLibraries', () => ({
  useGetLibraries: () => ({
    data: [{ id: 1, name: 'Movies', path: '/media/movies', enabled: true }],
    refetch: vi.fn(),
  }),
}))

vi.mock('../../../api/generated/hooks/useCreateLibrary', () => ({
  useCreateLibrary: (opts: any) => {
    createLibOpts = opts
    return { mutate: createLibraryMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useDeleteLibrary', () => ({
  useDeleteLibrary: (opts: any) => {
    deleteLibOpts = opts
    return { mutate: deleteLibraryMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useGetUnmatchedMedia', () => ({
  useGetUnmatchedMedia: () => ({
    data: {
      total: 1,
      items: [
        {
          id: 99,
          file_name: 'Unknown.Movie.2024.mkv',
          file_path: '/media/movies/Unknown.Movie.2024.mkv',
          file_size: 2_000_000_000,
          duration_seconds: 5400,
        },
      ],
    },
    refetch: vi.fn(),
  }),
}))

vi.mock('#components/mao/manage/match-media-dialog', () => ({
  MatchMediaDialog: ({ initialTitle }: { initialTitle: string }) => (
    <div data-testid="match-dialog">{initialTitle}</div>
  ),
}))

describe('LibrariesTab', () => {
  it('renders libraries, unmatched media, triggers scan, and opens MatchMediaDialog', () => {
    triggerScanMutate.mockReset()
    render(<LibrariesTab scanStatus={{ is_scanning: false, current_file: '' } as any} />)

    expect(screen.getByText('Movies')).toBeInTheDocument()
    expect(screen.getByText('/media/movies')).toBeInTheDocument()
    expect(screen.getByText('Unknown.Movie.2024.mkv')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /scan all libraries/i }))
    expect(triggerScanMutate).toHaveBeenCalledWith({ body: {} })

    fireEvent.click(screen.getByRole('button', { name: /force rescan/i }))
    expect(triggerScanMutate).toHaveBeenCalledWith({ body: { force: true } })

    fireEvent.click(screen.getByTitle('Rescan library'))
    expect(triggerScanMutate).toHaveBeenCalledWith({ body: { library_id: 1 } })

    fireEvent.click(screen.getByTitle('Force rescan library'))
    expect(triggerScanMutate).toHaveBeenCalledWith({ body: { library_id: 1, force: true } })

    fireEvent.click(screen.getByRole('button', { name: /match/i }))
    expect(screen.getByTestId('match-dialog')).toBeInTheDocument()

    // Remove library button -> opens confirmation dialog
    fireEvent.click(screen.getByTitle('Remove library'))
    fireEvent.click(screen.getByRole('button', { name: /^remove$/i }))
    expect(deleteLibraryMutate).toHaveBeenCalledWith({ path: { id: 1 } }, expect.any(Object))

    // Add watched directory form
    fireEvent.change(screen.getByPlaceholderText('e.g. Movies'), { target: { value: 'Anime' } })
    fireEvent.change(screen.getByPlaceholderText(/\/media/i), { target: { value: '/media/anime' } })
    fireEvent.submit(screen.getByPlaceholderText('e.g. Movies').closest('form')!)
    expect(createLibraryMutate).toHaveBeenCalledWith({
      body: { name: 'Anime', path: '/media/anime' },
    })

    // Trigger mutation callbacks & active scan banner
    act(() => {
      triggerScanOpts?.mutation?.onSuccess?.()
      createLibOpts?.mutation?.onError?.(new Error('Invalid path'))
    })
    act(() => {
      createLibOpts?.mutation?.onSuccess?.()
      deleteLibOpts?.mutation?.onSuccess?.()
    })

    render(
      <LibrariesTab
        scanStatus={{
          is_scanning: true,
          current_file: '/media/movies/Dune.mkv',
          processed_files: 3,
          total_files: 10,
        } as any}
      />
    )
    expect(screen.getAllByText(/Scanning Filesystem/i).length).toBeGreaterThan(0)
  })
})
