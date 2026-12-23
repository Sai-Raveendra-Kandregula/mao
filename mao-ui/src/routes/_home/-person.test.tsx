import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { PersonPreview } from './-person'

const focusableHandlers = vi.hoisted(() => new Map<string, any>())
vi.mock('@noriginmedia/norigin-spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noriginmedia/norigin-spatial-navigation')>()
  return {
    ...actual,
    useFocusable: (opts: any) => {
      if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
      return actual.useFocusable(opts)
    },
  }
})

let mockSearch: Record<string, any> = { person_id: 0 }

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => vi.fn(),
    useSearch: () => mockSearch,
  }
})

let mockPersonState: any = {
  isLoading: false,
  data: {
    id: 9,
    name: 'Denis Villeneuve',
    biography: 'Canadian filmmaker.',
    birthday: '1967-10-03',
    deathday: '2099-01-01',
    place_of_birth: 'Gentilly, Quebec',
    known_for_department: 'Directing',
    profile_url: '/person/9.jpg',
  },
}

vi.mock('../../api/generated/hooks/useGetPersonById', () => ({
  useGetPersonById: ({ path }: any) => (path.id ? mockPersonState : { isLoading: false, data: undefined }),
}))

vi.mock('../../api/generated/clients/getMovies', () => ({
  getMovies: vi.fn(async () => ({
    data: [{ id: 1, title: 'Arrival', images: {} }],
    headers: new Headers({ 'X-Total-Count': '1' }),
  })),
}))

vi.mock('#components/mao/title-grid', () => ({
  TitleGrid: ({ movies }: any) => (
    <div data-testid="person-grid">{movies.map((m: any) => m.title).join(',')}</div>
  ),
}))

describe('PersonPreview', () => {
  it('returns null when person_id is 0 and renders person details + filmography when set', async () => {
    const qc = new QueryClient()
    mockSearch = { person_id: 0 }
    const { container, rerender } = render(
      <QueryClientProvider client={qc}>
        <PersonPreview />
      </QueryClientProvider>
    )
    expect(container.firstChild).toBeNull()

    mockSearch = { person_id: 9 }
    rerender(
      <QueryClientProvider client={qc}>
        <PersonPreview />
      </QueryClientProvider>
    )

    expect(screen.getByText('Denis Villeneuve')).toBeInTheDocument()
    expect(screen.getByText('Canadian filmmaker.')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText('Arrival')).toBeInTheDocument()
    })

    act(() => {
      const bio = focusableHandlers.get('PERSON_BIO')
      bio?.onArrowPress?.('down')
      bio?.onArrowPress?.('up')
      bio?.onArrowPress?.('right')
      bio?.onArrowPress?.('left')
      const back = focusableHandlers.get('PERSON_DIALOG_BACK')
      back?.onArrowPress?.('right')
      back?.onArrowPress?.('down')
      back?.onArrowPress?.('up')
    })

    // Close overlay via back button
    const buttons = screen.getAllByRole('button')
    fireEvent.click(buttons[0])

    // Loading state branch
    mockPersonState = { isLoading: true, data: undefined }
    rerender(
      <QueryClientProvider client={qc}>
        <PersonPreview />
      </QueryClientProvider>
    )
    expect(screen.getAllByRole('button').length).toBeGreaterThan(0)
  })
})
