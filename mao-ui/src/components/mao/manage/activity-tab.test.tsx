import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { ActivityTab } from './activity-tab'

const refetchMock = vi.fn()

let mockActivityState: any = {
  isLoading: false,
  isFetching: false,
  refetch: refetchMock,
  data: {
    summary: {
      unique_titles: 1,
      total_watch_seconds: 5400,
      total_plays: 3,
    },
    title_stats: [
      {
        movie_id: 1,
        title: 'Interstellar',
        play_count: 3,
        completed_count: 2,
        total_watch_seconds: 5400,
      },
    ],
    total_logs: 4,
    logs: [
      {
        id: 1,
        event_type: 'started_playing',
        movie_title: 'Interstellar',
        profile_name: 'Wayne',
        username: 'wayne',
        created_at: '2026-12-22T10:00:00Z',
      },
      {
        id: 2,
        event_type: 'logged_in',
        username: 'wayne',
        client_ip: '127.0.0.1',
        user_agent: 'Mozilla/5.0 Web0S',
        created_at: '2026-12-22T09:00:00Z',
      },
      {
        id: 3,
        event_type: 'stopped_playing',
        movie_title: 'Interstellar',
        profile_name: 'Wayne',
        details: 'Completed playback',
        created_at: '2026-12-22T11:30:00Z',
      },
      {
        id: 4,
        event_type: 'playback_error',
        movie_title: 'Dune',
        details: 'Codec error',
        user_agent: 'Mozilla/5.0 Chrome/120',
        created_at: 'invalid-date',
      },
    ],
  },
}

vi.mock('../../../api/generated/hooks/useGetActivity', () => ({
  useGetActivity: () => mockActivityState,
}))

describe('ActivityTab', () => {
  it('renders playback activity, switches between Playback and User sub-tabs, and refreshes', () => {
    render(<ActivityTab />)

    expect(screen.getAllByText('Interstellar').length).toBeGreaterThan(0)
    expect(screen.getAllByText('1h 30m').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: /user/i }))
    expect(screen.getByText(/webOS TV/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))
    expect(refetchMock).toHaveBeenCalledTimes(1)

    // Loading and empty states
    const orig = mockActivityState
    mockActivityState = { ...orig, isLoading: true, data: undefined }
    const { rerender } = render(<ActivityTab />)
    mockActivityState = {
      ...orig,
      isLoading: false,
      data: { summary: { unique_titles: 0, total_watch_seconds: 0, total_plays: 0 }, title_stats: [], total_logs: 0, logs: [] },
    }
    rerender(<ActivityTab />)
    mockActivityState = orig
  })
})
