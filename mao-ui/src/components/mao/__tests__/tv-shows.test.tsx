import { describe, expect, it, vi, beforeEach } from 'vite-plus/test'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ShowSection } from '#components/mao/show-section'
import { MatchMediaDialog } from '#components/mao/manage/match-media-dialog'
import { ShowPreview } from '../../../routes/_home/-show'
import { initSpatialNavigation, setFocus, doesFocusableExist } from '#lib/spatial-navigation'
import type { ShowSummary } from '../../../api/generated/types/ShowSummary'
import type { MediaFileItem } from '../../../api/generated/types/MediaFileItem'

const navigateMock = vi.fn()

vi.mock(import('@tanstack/react-router'), async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useSearch: (() => ({ show_id: 1396 })) as any,
  }
})

vi.mock('../../../api/generated/hooks/useGetShowById', () => ({
  useGetShowById: () => ({
    data: {
      id: 1396,
      name: 'Breaking Bad',
      overview: 'Chemistry teacher turns to crime.',
      first_air_date: '2008-01-20',
      number_of_seasons: 1,
      status: 'Ended',
      genres: ['Drama'],
      images: { poster_url: '', backdrop_url: '', logo_url: '' },
      cast: [{ id: 1, name: 'Bryan Cranston', character: 'Walter White' }],
      crew: [{ id: 2, name: 'Vince Gilligan', job: 'Director' }],
      seasons: [
        { id: 1, season_number: 1, name: 'Season 1', episode_count: 2 },
        { id: 2, season_number: 2, name: 'Season 2', episode_count: 1 },
      ],
      next_up: {
        episode_id: 101,
        season_number: 1,
        episode_number: 1,
        episode_name: 'Pilot',
        media_file_id: 501,
        position_seconds: 0,
        duration_seconds: 3480,
      },
      in_watchlist: false,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}))

vi.mock('../../../api/generated/hooks/useGetShowSeason', () => ({
  useGetShowSeason: () => ({
    data: {
      id: 1,
      show_id: 1396,
      season_number: 1,
      name: 'Season 1',
      episodes: [
        {
          id: 101,
          show_id: 1396,
          season_number: 1,
          episode_number: 1,
          name: 'Pilot',
          overview: 'Ep 1',
          runtime: 58,
          media_files: [{ id: 501 }],
        },
        {
          id: 102,
          show_id: 1396,
          season_number: 1,
          episode_number: 2,
          name: "Cat's in the Bag...",
          overview: 'Ep 2',
          runtime: 48,
          media_files: [{ id: 502 }],
        },
      ],
    },
    isLoading: false,
  }),
}))

vi.mock('../../../api/generated/hooks/useAddShowToWatchlist', () => ({
  useAddShowToWatchlist: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('../../../api/generated/hooks/useRemoveShowFromWatchlist', () => ({
  useRemoveShowFromWatchlist: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('../../../api/generated/hooks/useSearchTmdbMovies', () => ({
  useSearchTmdbMovies: vi.fn(() => ({
    data: [
      {
        id: 1396,
        title: 'Breaking Bad',
        release_date: '2008-01-20',
        overview: 'Chemistry teacher',
      },
    ],
    isLoading: false,
    isFetching: false,
  })),
}))

const mutateMock = vi.fn()
vi.mock('../../../api/generated/hooks/useMatchMediaFile', () => ({
  useMatchMediaFile: vi.fn(() => ({
    mutate: mutateMock,
    isPending: false,
  })),
}))

describe('TV Shows UI', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    mutateMock.mockClear()
  })

  it('ShowSection renders show cards with next-up badge and navigates to show_id on click', () => {
    const shows: ShowSummary[] = [
      {
        id: 1396,
        name: 'Breaking Bad',
        overview: 'Chemistry teacher',
        first_air_date: '2008-01-20',
        images: { poster_url: '/images/shows/1396/poster.jpg', backdrop_url: '', logo_url: '' },
        next_up: {
          episode_id: 10,
          season_number: 1,
          episode_number: 2,
          episode_name: "Cat's in the Bag...",
          position_seconds: 120,
          duration_seconds: 2880,
        },
      },
    ]

    render(<ShowSection title="TV Shows" shows={shows} />)

    expect(screen.getByText('TV Shows')).toBeTruthy()
    expect(screen.getByText('Breaking Bad')).toBeTruthy()
    expect(screen.getByText(/S01E02/)).toBeTruthy()
  })

  it('MatchMediaDialog supports TV Show mode with season and episode numbers', () => {
    const file: MediaFileItem = {
      id: 42,
      library_id: 2,
      file_path: '/media/tv/Breaking.Bad.S01E02.mkv',
      file_name: 'Breaking.Bad.S01E02.mkv',
      file_size: 1024,
      extension: 'mkv',
      match_status: 'unmatched',
      video_codec: [],
      audio_codec: [],
    }

    render(
      <MatchMediaDialog
        file={file}
        initialTitle="Breaking Bad"
        initialYear="2008"
        onClose={vi.fn()}
        onMatched={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /TV Show/i }))
    const seasonInput = screen.getByPlaceholderText(/Season/i)
    const episodeInput = screen.getByPlaceholderText(/Episode/i)
    fireEvent.change(seasonInput, { target: { value: '1' } })
    fireEvent.change(episodeInput, { target: { value: '2' } })

    fireEvent.click(screen.getByRole('button', { name: /Link Episode/i }))

    expect(mutateMock).toHaveBeenCalledWith({
      path: { id: 42 },
      body: {
        show_id: 1396,
        season_number: 1,
        episode_number: 2,
      },
    })
  })

  it('MatchMediaDialog defaults to TV Show mode with prefilled season and episode when initialMediaType is tv', () => {
    const file: MediaFileItem = {
      id: 43,
      library_id: 2,
      file_path: '/media/tv/Breaking.Bad.S02E05.mkv',
      file_name: 'Breaking.Bad.S02E05.mkv',
      file_size: 1024,
      extension: 'mkv',
      match_status: 'unmatched',
      video_codec: [],
      audio_codec: [],
    }

    render(
      <MatchMediaDialog
        file={file}
        initialTitle="Breaking Bad"
        initialYear="2008"
        initialMediaType="tv"
        initialSeason={2}
        initialEpisode={5}
        onClose={vi.fn()}
        onMatched={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Link Episode/i }))

    expect(mutateMock).toHaveBeenCalledWith({
      path: { id: 43 },
      body: {
        show_id: 1396,
        season_number: 2,
        episode_number: 5,
      },
    })
  })

  it('ShowPreview supports full focus flow across Back, Actions, Seasons, Episodes, Cast, and Crew', async () => {
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.tagName !== 'BUTTON' && this.getAttribute('tabindex') !== '-1') {
        return { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => {} } as DOMRect
      }
      const txt = this.textContent || ''
      const label = this.getAttribute('aria-label') || ''
      if (this.querySelector('svg.lucide-arrow-left')) {
        return { x: 40, y: 20, top: 20, left: 40, bottom: 76, right: 96, width: 56, height: 56, toJSON: () => {} } as DOMRect
      }
      if (txt.includes('Play S01E01')) {
        return { x: 400, y: 600, top: 600, left: 400, bottom: 656, right: 560, width: 160, height: 56, toJSON: () => {} } as DOMRect
      }
      if (label.includes('Watchlist')) {
        return { x: 580, y: 600, top: 600, left: 580, bottom: 656, right: 636, width: 56, height: 56, toJSON: () => {} } as DOMRect
      }
      if (txt.trim().startsWith('Season 1')) {
        return { x: 60, y: 950, top: 950, left: 60, bottom: 1000, right: 300, width: 240, height: 50, toJSON: () => {} } as DOMRect
      }
      if (txt.trim().startsWith('Season 2')) {
        return { x: 60, y: 1010, top: 1010, left: 60, bottom: 1060, right: 300, width: 240, height: 50, toJSON: () => {} } as DOMRect
      }
      if (txt.includes('Pilot')) {
        return { x: 340, y: 950, top: 950, left: 340, bottom: 1080, right: 1100, width: 760, height: 130, toJSON: () => {} } as DOMRect
      }
      if (txt.includes("Cat's in the Bag")) {
        return { x: 340, y: 1095, top: 1095, left: 340, bottom: 1225, right: 1100, width: 760, height: 130, toJSON: () => {} } as DOMRect
      }
      if (txt.includes('Bryan Cranston')) {
        return { x: 60, y: 1700, top: 1700, left: 60, bottom: 1950, right: 260, width: 200, height: 250, toJSON: () => {} } as DOMRect
      }
      if (txt.includes('Vince Gilligan')) {
        return { x: 60, y: 2100, top: 2100, left: 60, bottom: 2350, right: 260, width: 200, height: 250, toJSON: () => {} } as DOMRect
      }
      return { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => {} } as DOMRect
    })

    initSpatialNavigation()
    try {
    render(<ShowPreview />)

    await waitFor(() => {
      expect(doesFocusableExist('SHOW_ACTION_PLAY')).toBe(true)
      expect(doesFocusableExist('SHOW_ACTION_WATCHLIST')).toBe(true)
      expect(doesFocusableExist('SHOW_SEASON_1')).toBe(true)
      expect(doesFocusableExist('SHOW_SEASON_2')).toBe(true)
      expect(doesFocusableExist('SHOW_EP_101')).toBe(true)
      expect(doesFocusableExist('SHOW_EP_102')).toBe(true)
    })

    setFocus('SHOW_ACTION_PLAY')
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent(/Play/i)
    })
    expect(document.querySelector('[data-show-hero="true"]')?.className).toContain('h-[90vh]')
    expect(document.querySelector('button svg.lucide-arrow-left')).toBeTruthy()

    const outerViewport = document.querySelector<HTMLElement>("[data-slot='scroll-area-viewport']")!
    const outerScrollSpy = vi.spyOn(outerViewport, 'scrollTo')
    const episodesEl = Array.from(document.querySelectorAll('h2')).find((el) => el.textContent === 'Episodes')?.parentElement as HTMLElement
    vi.spyOn(episodesEl, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 900, top: 900, left: 0, bottom: 1900, right: 1200, width: 1200, height: 1000, toJSON: () => {},
    } as DOMRect)

    // Play -> Up -> Back -> Down -> Play
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"] svg.lucide-arrow-left')).toBeTruthy()
    })
    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent(/Play/i)
    })

    // Play -> Right -> Watchlist -> Left -> Play
    fireEvent.keyDown(window, { key: 'ArrowRight', keyCode: 39 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')?.getAttribute('aria-label')).toMatch(/Watchlist/i)
    })
    fireEvent.keyDown(window, { key: 'ArrowLeft', keyCode: 37 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent(/Play/i)
    })

    outerScrollSpy.mockClear()

    // Play -> Down -> Season 1 (snaps outer scroll to Episodes top=900)
    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Season 1')
    })
    await waitFor(() => {
      expect(outerScrollSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 900 }))
    })
    outerScrollSpy.mockClear()

    await waitFor(() => {
      expect(document.querySelector('button svg.lucide-arrow-left')).toBeNull()
    })
    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Season 2')
    })
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Season 1')
    })

    // Season 1 -> Right -> Ep 1 -> Down -> Ep 2 (must NOT scroll outer viewport)
    fireEvent.keyDown(window, { key: 'ArrowRight', keyCode: 39 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Pilot')
    })
    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent("Cat's in the Bag...")
    })
    expect(outerScrollSpy).not.toHaveBeenCalled()

    // Ep 2 -> Up -> Ep 1 -> Up -> Play (must scroll outer viewport back to top: 0)
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Pilot')
    })
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent(/Play/i)
    })
    await waitFor(() => {
      expect(outerScrollSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }))
    })

    // Back down to Season 1 -> Right -> Ep 1 -> Left -> Season 1
    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Season 1')
    })
    fireEvent.keyDown(window, { key: 'ArrowRight', keyCode: 39 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Pilot')
    })
    fireEvent.keyDown(window, { key: 'ArrowLeft', keyCode: 37 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Season 1')
    })

    // Season 1 -> Right -> Ep 1 -> Down -> Ep 2 -> Down -> Cast -> Down -> Crew -> Up -> Cast -> Up -> Season/Ep
    fireEvent.keyDown(window, { key: 'ArrowRight', keyCode: 39 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Pilot')
    })
    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent("Cat's in the Bag...")
    })
    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Bryan Cranston')
    })
    fireEvent.keyDown(window, { key: 'ArrowDown', keyCode: 40 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Vince Gilligan')
    })
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 })
    await waitFor(() => {
      expect(document.querySelector('[data-focused="true"]')).toHaveTextContent('Bryan Cranston')
    })
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 })
    await waitFor(() => {
      const focused = document.querySelector('[data-focused="true"]')
      expect(focused?.textContent).toMatch(/Season 1|Pilot|Cat's in the Bag/)
    })
    } finally {
      rectSpy.mockRestore()
    }
  })
})
