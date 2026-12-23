import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { UsersTab } from './users-tab'

const createUserMutate = vi.fn()
const updateUserMutate = vi.fn()
const deleteUserMutate = vi.fn()

vi.mock('../../../api/generated/hooks/useGetUsers', () => ({
  useGetUsers: () => ({
    data: [
      { id: 1, username: 'admin', is_admin: true, created_at: '2026-01-01T00:00:00Z' },
      { id: 2, username: 'alice', is_admin: false, created_at: '2026-01-02T00:00:00Z' },
    ],
    refetch: vi.fn(),
  }),
}))

let createUserOpts: any
let updateUserOpts: any
let deleteUserOpts: any

vi.mock('../../../api/generated/hooks/useCreateUser', () => ({
  useCreateUser: (opts: any) => {
    createUserOpts = opts
    return { mutate: createUserMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useUpdateUser', () => ({
  useUpdateUser: (opts: any) => {
    updateUserOpts = opts
    return { mutate: updateUserMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useDeleteUser', () => ({
  useDeleteUser: (opts: any) => {
    deleteUserOpts = opts
    return { mutate: deleteUserMutate, isPending: false }
  },
}))

describe('UsersTab', () => {
  it('renders users, validates create form, and submits create user', () => {
    createUserMutate.mockReset()
    render(<UsersTab currentUserId={1} />)

    expect(screen.getByText('admin')).toBeInTheDocument()
    expect(screen.getByText('alice')).toBeInTheDocument()

    const userInput = screen.getByPlaceholderText('e.g. sarah')
    fireEvent.submit(userInput.closest('form')!)
    expect(screen.getAllByText(/required/i).length).toBeGreaterThan(0)

    fireEvent.change(userInput, { target: { value: 'bob' } })
    fireEvent.change(screen.getByPlaceholderText('Create user password'), { target: { value: 'secret123' } })
    fireEvent.submit(userInput.closest('form')!)

    expect(createUserMutate).toHaveBeenCalledWith({
      body: { username: 'bob', password: 'secret123', is_admin: false },
    })

    // Promote non-admin user & delete user
    fireEvent.click(screen.getByRole('button', { name: /promote to admin/i }))
    expect(updateUserMutate).toHaveBeenCalledWith({
      path: { id: 2 },
      body: { is_admin: true },
    })

    const deleteButtons = screen.getAllByTitle('Delete account')
    fireEvent.click(deleteButtons[0])
    expect(deleteUserMutate).toHaveBeenCalledWith({ path: { id: 2 } })

    // Trigger mutation onError and onSuccess callbacks
    act(() => {
      createUserOpts?.mutation?.onError?.(new Error('User exists'))
    })
    expect(screen.getAllByText(/User exists/i).length).toBeGreaterThan(0)
    act(() => {
      createUserOpts?.mutation?.onSuccess?.()
      updateUserOpts?.mutation?.onError?.(new Error('Update failed'))
      updateUserOpts?.mutation?.onSuccess?.()
      deleteUserOpts?.mutation?.onError?.(new Error('Delete failed'))
      deleteUserOpts?.mutation?.onSuccess?.()
    })
  })
})
