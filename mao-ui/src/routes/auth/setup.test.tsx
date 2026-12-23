import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'

const navigateMock = vi.fn()
const setTypeMock = vi.fn()
const loginCtxMock = vi.fn()
const mutateAsyncMock = vi.fn()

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

vi.mock('../../context/header', () => ({
  useHeaderContext: () => ({ setType: setTypeMock }),
}))

let mockAuthSetupState = {
  login: loginCtxMock,
  isSetup: false,
  isCheckingSetup: false,
  token: null as string | null,
  activeProfile: null as any,
}

vi.mock('../../context/auth', () => ({
  useAuth: () => mockAuthSetupState,
}))

vi.mock('../../api/generated/hooks/useSetupServer', () => ({
  useSetupServer: () => ({ mutateAsync: mutateAsyncMock, isPending: false }),
}))

vi.mock('../../lib/spatial-navigation', () => ({
  useFocusable: () => ({ ref: { current: null }, focused: false, focusKey: 'MOCK' }),
  FocusContext: { Provider: ({ children }: any) => children },
  setFocus: vi.fn(),
}))

import { Route } from './setup'

describe('SetupPage', () => {
  it('validates required fields, submits setup, logs in, and navigates to /profiles', async () => {
    const SetupPage = (Route as any).options?.component || (Route as any).component
    expect(SetupPage).toBeTypeOf('function')

    mutateAsyncMock.mockResolvedValue({
      token: 'setup-jwt',
      user: { id: 1, username: 'admin', is_admin: true },
    })
    loginCtxMock.mockResolvedValue(undefined)

    render(<SetupPage />)
    expect(setTypeMock).toHaveBeenCalledWith('hidden')

    const serverInput = screen.getByDisplayValue('Mao Media Server')
    fireEvent.submit(serverInput.closest('form')!)
    expect(screen.getByText(/Please fill in username, password, and profile name/i)).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText(/password/i), { target: { value: 'admin123' } })
    fireEvent.submit(serverInput.closest('form')!)

    await waitFor(() => {
      expect(mutateAsyncMock).toHaveBeenCalledWith({
        body: {
          server_name: 'Mao Media Server',
          admin_username: 'admin',
          admin_password: 'admin123',
          admin_profile_name: 'Owner',
          admin_pin: undefined,
        },
      })
      expect(loginCtxMock).toHaveBeenCalled()
      expect(navigateMock).toHaveBeenCalledWith({ to: '/' })
    })

    // Server failure displays error
    mutateAsyncMock.mockRejectedValueOnce({ data: { error: 'Setup failed' } })
    fireEvent.submit(serverInput.closest('form')!)
    await waitFor(() => {
      expect(screen.getByText('Setup failed')).toBeInTheDocument()
    })

    // Already setup redirects
    mockAuthSetupState = { ...mockAuthSetupState, isSetup: true }
    render(<SetupPage />)
    expect(navigateMock).toHaveBeenCalledWith({ to: '/auth/login' })
    mockAuthSetupState = { ...mockAuthSetupState, isSetup: false }
  })
})
