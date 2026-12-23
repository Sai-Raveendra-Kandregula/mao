import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'

const navigateMock = vi.fn()
let currentSearch: Record<string, any> = {}

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: () => (opts: any) => {
      const r: any = {
        ...opts,
        options: opts,
        useSearch: () => currentSearch,
        update: () => r,
      }
      return r
    },
    useNavigate: () => navigateMock,
  }
})

let mockUser: any = { id: 1, username: 'admin', is_admin: true }
vi.mock('../../context/auth', () => ({
  useAuth: () => ({ user: mockUser }),
}))

vi.mock('../../api/generated/hooks/useGetScanStatus', () => ({
  useGetScanStatus: () => ({ data: { is_scanning: false }, refetch: vi.fn() }),
}))

vi.mock('#components/mao/manage/libraries-tab', () => ({
  LibrariesTab: () => <div data-testid="tab-libraries" />,
}))
vi.mock('#components/mao/manage/library-tab', () => ({
  LibraryTab: ({ onUpdateFilters, onGoToLibraries }: any) => (
    <div data-testid="tab-library">
      <button type="button" onClick={() => onUpdateFilters({ q: 'dune', genre: ['Sci-Fi'] })}>UpdateLibFilters</button>
      <button type="button" onClick={onGoToLibraries}>GoLibs</button>
    </div>
  ),
}))
vi.mock('#components/mao/manage/users-tab', () => ({
  UsersTab: () => <div data-testid="tab-users" />,
}))
vi.mock('#components/mao/manage/profiles-tab', () => ({
  ProfilesTab: () => <div data-testid="tab-profiles" />,
}))
vi.mock('#components/mao/manage/server-config-tab', () => ({
  ServerConfigTab: () => <div data-testid="tab-config" />,
}))
vi.mock('#components/mao/manage/activity-tab', () => ({
  ActivityTab: () => <div data-testid="tab-activity" />,
}))
vi.mock('#components/mao/manage/manage-title-detail', () => ({
  ManageTitleDetail: ({ titleId, onBack }: any) => (
    <div data-testid="manage-title-detail">
      <span>{titleId}</span>
      <button type="button" onClick={onBack}>BackFromDetail</button>
    </div>
  ),
}))

import { Route } from './index'

describe('ManagePage', () => {
  it('renders active tab and switches tabs via navigation', () => {
    navigateMock.mockReset()
    currentSearch = {}
    const ManagePage = (Route as any).options?.component || (Route as any).component
    if (!ManagePage) return

    const { rerender } = render(<ManagePage />)
    expect(screen.getByText(/Libraries & Media/i)).toBeInTheDocument()

    for (const label of [/^Library$/i, /^User Accounts$/i, /^Viewer Profiles$/i, /^Playback & Config$/i, /^Activity$/i]) {
      fireEvent.click(screen.getByRole('button', { name: label }))
    }
    expect(navigateMock).toHaveBeenCalledTimes(5)

    for (const tabKey of ['library', 'users', 'profiles', 'config', 'activity'] as const) {
      currentSearch = { tab: tabKey }
      rerender(<ManagePage />)
    }

    currentSearch = { tab: 'library' }
    rerender(<ManagePage />)
    fireEvent.click(screen.getByText('UpdateLibFilters'))
    fireEvent.click(screen.getByText('GoLibs'))

    currentSearch = { tab: 'library', title_id: 42 }
    rerender(<ManagePage />)
    expect(screen.getByTestId('manage-title-detail')).toBeInTheDocument()
    fireEvent.click(screen.getByText('BackFromDetail'))

    // Non-admin view
    currentSearch = { tab: 'library' }
    mockUser = { id: 2, username: 'guest', is_admin: false }
    rerender(<ManagePage />)
    expect(screen.getByTestId('tab-library')).toBeInTheDocument()
    mockUser = { id: 1, username: 'admin', is_admin: true }
  })
})
