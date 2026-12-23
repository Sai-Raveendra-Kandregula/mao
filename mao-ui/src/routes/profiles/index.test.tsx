import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'

const navigateMock = vi.fn()
const selectProfileCtxMock = vi.fn()
const selectProfileMutateAsync = vi.fn()
const createProfileMutateAsync = vi.fn()
const verifyPinMutateAsync = vi.fn()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    createFileRoute: () => (opts: any) => {
      const r: any = { ...opts, options: opts, update: () => r }
      return r
    },
    useNavigate: () => navigateMock,
  }
})

vi.mock('../../lib/spatial-navigation', () => ({
  useFocusable: () => ({ ref: { current: null }, focused: false, focusKey: 'MOCK' }),
  FocusContext: { Provider: ({ children }: any) => children },
  setFocus: vi.fn(),
  doesFocusableExist: () => true,
}))

vi.mock('../../context/header', () => ({
  useHeaderContext: () => ({ setType: vi.fn() }),
}))

vi.mock('../../context/auth', () => ({
  useAuth: () => ({
    user: { id: 1, username: 'wayne' },
    token: 'tok',
    selectProfile: selectProfileCtxMock,
    logout: vi.fn(),
  }),
}))

vi.mock('../../api/generated/hooks/useGetProfiles', () => ({
  useGetProfiles: () => ({
    data: [
      { id: 1, name: 'Wayne', is_admin: true, has_pin: false, avatar_color: '#7c3aed' },
      { id: 2, name: 'Locked', is_admin: false, has_pin: true, avatar_color: '#2563eb' },
    ],
    isLoading: false,
    refetch: vi.fn(),
  }),
}))

vi.mock('../../api/generated/hooks/useCreateProfile', () => ({
  useCreateProfile: () => ({ mutateAsync: createProfileMutateAsync, isPending: false }),
}))

vi.mock('../../api/generated/hooks/useSelectProfile', () => ({
  useSelectProfile: () => ({ mutateAsync: selectProfileMutateAsync, isPending: false }),
}))

vi.mock('../../api/generated/hooks/useVerifyProfilePIN', () => ({
  useVerifyProfilePIN: () => ({ mutateAsync: verifyPinMutateAsync, isPending: false }),
}))

import { Route } from './index'

describe('ProfilesPage', () => {
  it('renders profiles, selects unlocked profile, and opens PIN dialog for locked profile', async () => {
    const ProfilesPage = (Route as any).options?.component || (Route as any).component
    expect(ProfilesPage).toBeTypeOf('function')

    selectProfileMutateAsync.mockResolvedValue({
      profile: { id: 1, name: 'Wayne', is_admin: true, has_pin: false },
    })

    render(<ProfilesPage />)
    expect(screen.getByText('Wayne')).toBeInTheDocument()
    expect(screen.getByText('Locked')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Wayne'))
    await waitFor(() => {
      expect(selectProfileMutateAsync).toHaveBeenCalledWith({ path: { id: 1 } })
      expect(selectProfileCtxMock).toHaveBeenCalled()
      expect(navigateMock).toHaveBeenCalledWith({ to: '/' })
    })

    fireEvent.click(screen.getByText('Locked'))
    expect(screen.getByText(/Enter PIN/i)).toBeInTheDocument()

    verifyPinMutateAsync.mockResolvedValue({
      profile: { id: 2, name: 'Locked', is_admin: false, has_pin: true },
    })
    fireEvent.keyDown(window, { key: '1', keyCode: 49 })
    fireEvent.keyDown(window, { key: 'Backspace', keyCode: 8 })
    fireEvent.keyDown(window, { key: '1', keyCode: 49 })
    fireEvent.keyDown(window, { key: '2', keyCode: 50 })
    fireEvent.keyDown(window, { key: '3', keyCode: 51 })
    fireEvent.keyDown(window, { key: '4', keyCode: 52 })
    await waitFor(() => {
      expect(verifyPinMutateAsync).toHaveBeenCalledWith({
        path: { id: 2 },
        body: { pin: '1234' },
      })
    })

    // Close PIN dialog via Escape
    fireEvent.keyDown(window, { key: 'Escape', keyCode: 27 })

    // Open Add Profile dialog and create profile
    const addBtn = screen.queryByText(/Add Profile/i)
    if (addBtn) {
      createProfileMutateAsync.mockResolvedValue({ id: 3, name: 'Kids', has_pin: false })
      fireEvent.click(addBtn)
      const nameInput = screen.getByRole('textbox')
      fireEvent.change(nameInput, { target: { value: 'Kids' } })
      fireEvent.submit(nameInput.closest('form')!)
      await waitFor(() => {
        expect(createProfileMutateAsync).toHaveBeenCalled()
      })
    }
  })
})
