import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { ProfileOverlay } from './profile-overlay'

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

const mutateAsyncMock = vi.fn()
const selectProfileMock = vi.fn()
let mockIsTV = false

vi.mock('#lib/platform', () => ({
  isWebOS: () => mockIsTV,
  useIsWebOS: () => mockIsTV,
}))

const mockActiveProfile = {
  id: 1,
  name: 'Wayne',
  subtitle_preferences: {
    style: 'white_on_black',
    bg_transparency: 20,
    preferred_languages: ['en'],
    prefer_sdh: false,
  },
}

vi.mock('../../context/auth', () => ({
  useAuth: () => ({
    activeProfile: mockActiveProfile,
    selectProfile: selectProfileMock,
  }),
}))

vi.mock('../../api/generated/hooks/useUpdateProfile', () => ({
  useUpdateProfile: () => ({
    mutateAsync: mutateAsyncMock,
    isPending: false,
  }),
}))

describe('ProfileOverlay', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    mockIsTV = false
    localStorage.clear()
  })

  it('returns null when closed and switches tabs, triggers switch profile and sign out', async () => {
    localStorage.setItem('mao_recent_servers', JSON.stringify(['http://192.168.1.10:8088']))
    const onOpenChange = vi.fn()
    const onSwitchProfile = vi.fn()
    const onSignOut = vi.fn()

    const { container, rerender } = render(
      <ProfileOverlay
        open={false}
        onOpenChange={onOpenChange}
        onSwitchProfile={onSwitchProfile}
        onSignOut={onSignOut}
      />
    )
    expect(container.firstChild).toBeNull()

    rerender(
      <ProfileOverlay
        open={true}
        onOpenChange={onOpenChange}
        onSwitchProfile={onSwitchProfile}
        onSignOut={onSignOut}
      />
    )

    expect(screen.getByText('Account')).toBeInTheDocument()

    // Trigger spatial focus & arrow navigation on Account group & options
    act(() => {
      focusableHandlers.get('PROFILE_GROUP_account')?.onFocus?.()
      focusableHandlers.get('PROFILE_GROUP_account')?.onArrowPress?.('left')
      focusableHandlers.get('PROFILE_GROUP_account')?.onArrowPress?.('right')
      focusableHandlers.get('PROFILE_GROUP_account')?.onArrowPress?.('up')
      focusableHandlers.get('PROFILE_OPT_SWITCH_PROFILE')?.onArrowPress?.('left')
      focusableHandlers.get('PROFILE_OPT_SWITCH_PROFILE')?.onArrowPress?.('up')
      focusableHandlers.get('PROFILE_OPT_SWITCH_PROFILE')?.onArrowPress?.('down')
      focusableHandlers.get('PROFILE_OPT_SIGN_OUT')?.onArrowPress?.('left')
      focusableHandlers.get('PROFILE_OPT_SIGN_OUT')?.onArrowPress?.('down')
      focusableHandlers.get('PROFILE_OPT_SIGN_OUT')?.onArrowPress?.('up')
    })

    fireEvent.click(screen.getByText(/Switch Profile/i))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onSwitchProfile).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByText(/Sign Out/i))
    expect(onSignOut).toHaveBeenCalledTimes(1)

    // Wait for initial focus timer on Account to settle, then switch to Subtitles
    await new Promise((r) => setTimeout(r, 80))
    fireEvent.click(screen.getByText('Subtitles'))
    expect(screen.getAllByText(/Subtitle Preferences/i).length).toBeGreaterThan(0)

    mutateAsyncMock.mockResolvedValue({
      id: 1,
      name: 'Wayne',
      subtitle_preferences: { style: 'yellow_on_black', bg_transparency: 40, preferred_languages: ['en'], prefer_sdh: false },
    })
    fireEvent.click(screen.getByText(/Yellow on Black/i))
    await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalled())

    // Trigger transparency button + SDH + language spatial arrow presses
    fireEvent.click(screen.getByText('40%'))
    fireEvent.click(screen.getByText(/Prefer SDH Subtitles/i))
    fireEvent.click(screen.getByText('Japanese'))
    act(() => {
      focusableHandlers.get('PROFILE_SUB_SDH')?.onArrowPress?.('left')
      focusableHandlers.get('PROFILE_SUB_SDH')?.onArrowPress?.('up')
      focusableHandlers.get('PROFILE_SUB_SDH')?.onArrowPress?.('down')
      focusableHandlers.get('PROFILE_SUB_LANG_en')?.onArrowPress?.('left')
      focusableHandlers.get('PROFILE_SUB_LANG_ja')?.onArrowPress?.('left')
    })

    // Wait for async setFocus from subtitle arrow-left handlers before switching to Server tab
    await new Promise((r) => setTimeout(r, 20))
    mockIsTV = true
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false } as Response)
    rerender(
      <ProfileOverlay
        open={true}
        onOpenChange={onOpenChange}
        onSwitchProfile={onSwitchProfile}
        onSignOut={onSignOut}
      />
    )
    fireEvent.click(screen.getByText('Server'))
    expect(screen.getByText('Switch Server')).toBeInTheDocument()

    // Virtual keyboard actions
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    fireEvent.click(screen.getByRole('button', { name: 'http://' }))
    fireEvent.click(screen.getByRole('button', { name: '1' }))
    fireEvent.click(screen.getByRole('button', { name: /Del/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())

    // Empty server error branch
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(screen.getByText(/Enter a server URL/i)).toBeInTheDocument()

    // Recent server click + arrow press
    fireEvent.click(screen.getByText('http://192.168.1.10:8088'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    act(() => {
      focusableHandlers.get('PROFILE_SERVER_CONNECT')?.onArrowPress?.('left')
      focusableHandlers.get('PROFILE_SERVER_CONNECT')?.onArrowPress?.('up')
      focusableHandlers.get('PROFILE_SERVER_RECENT_0')?.onArrowPress?.('left')
    })
  })
})
