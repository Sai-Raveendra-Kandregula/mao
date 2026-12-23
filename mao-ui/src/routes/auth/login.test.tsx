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

let mockIsSetup = true
vi.mock('../../context/auth', () => ({
  useAuth: () => ({ login: loginCtxMock, isSetup: mockIsSetup }),
}))

vi.mock('../../api/generated/hooks/useLogin', () => ({
  useLogin: () => ({ mutateAsync: mutateAsyncMock, isPending: false }),
}))

vi.mock('../../lib/spatial-navigation', () => ({
  useFocusable: () => ({ ref: { current: null }, focused: false, focusKey: 'MOCK' }),
  FocusContext: { Provider: ({ children }: any) => children },
  setFocus: vi.fn(),
}))

import { Route } from './login'

describe('LoginPage', () => {
  it('submits credentials, calls auth.login, and navigates to /profiles', async () => {
    const LoginPage = (Route as any).options?.component || (Route as any).component
    expect(LoginPage).toBeTypeOf('function')

    mutateAsyncMock.mockResolvedValue({
      token: 'jwt-123',
      user: { id: 1, username: 'wayne' },
    })
    loginCtxMock.mockResolvedValue(undefined)

    render(<LoginPage />)
    expect(setTypeMock).toHaveBeenCalledWith('hidden')

    fireEvent.change(screen.getByPlaceholderText(/username/i), { target: { value: 'wayne' } })
    fireEvent.change(screen.getByPlaceholderText(/password/i), { target: { value: 'secret' } })
    fireEvent.submit(screen.getByPlaceholderText(/username/i).closest('form')!)

    await waitFor(() => {
      expect(mutateAsyncMock).toHaveBeenCalledWith({
        body: { username: 'wayne', password: 'secret' },
      })
      expect(loginCtxMock).toHaveBeenCalledWith('jwt-123', { id: 1, username: 'wayne' })
      expect(navigateMock).toHaveBeenCalledWith({ to: '/profiles' })
    })

    // Invalid credentials displays server error
    mutateAsyncMock.mockRejectedValueOnce({ data: { error: 'Invalid credentials' } })
    fireEvent.submit(screen.getByPlaceholderText(/username/i).closest('form')!)
    await waitFor(() => {
      expect(screen.getByText('Invalid credentials')).toBeInTheDocument()
    })

    // Empty fields validation + !isSetup redirect
    fireEvent.change(screen.getByPlaceholderText(/username/i), { target: { value: '' } })
    fireEvent.change(screen.getByPlaceholderText(/password/i), { target: { value: '' } })
    fireEvent.submit(screen.getByPlaceholderText(/username/i).closest('form')!)
    expect(screen.getByText(/required|enter/i)).toBeInTheDocument()

    mockIsSetup = false
    render(<LoginPage />)
    expect(navigateMock).toHaveBeenCalledWith({ to: '/auth/setup' })
    mockIsSetup = true
  })
})
