import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { ProfilesTab } from './profiles-tab'

const createProfileMutate = vi.fn()
const updateProfileMutate = vi.fn()
const deleteProfileMutate = vi.fn()

vi.mock('../../../api/generated/hooks/useGetProfiles', () => ({
  useGetProfiles: () => ({
    data: [
      { id: 1, name: 'Owner', is_admin: true, has_pin: true },
      { id: 2, name: 'Kids', is_admin: false, has_pin: false },
    ],
    refetch: vi.fn(),
  }),
}))

let createProfileOpts: any
let updateProfileOpts: any
let deleteProfileOpts: any

vi.mock('../../../api/generated/hooks/useCreateProfile', () => ({
  useCreateProfile: (opts: any) => {
    createProfileOpts = opts
    return { mutate: createProfileMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useUpdateProfile', () => ({
  useUpdateProfile: (opts: any) => {
    updateProfileOpts = opts
    return { mutate: updateProfileMutate, isPending: false }
  },
}))

vi.mock('../../../api/generated/hooks/useDeleteProfile', () => ({
  useDeleteProfile: (opts: any) => {
    deleteProfileOpts = opts
    return { mutate: deleteProfileMutate, isPending: false }
  },
}))

describe('ProfilesTab', () => {
  it('renders profiles, validates profile creation, and submits new profile', () => {
    createProfileMutate.mockReset()
    render(<ProfilesTab />)

    expect(screen.getByText('Owner')).toBeInTheDocument()
    expect(screen.getByText('Kids')).toBeInTheDocument()

    const nameInput = screen.getByPlaceholderText('e.g. Kids')
    fireEvent.submit(nameInput.closest('form')!)
    expect(screen.getByText(/Profile name is required/i)).toBeInTheDocument()

    fireEvent.change(nameInput, { target: { value: 'Guest' } })
    fireEvent.submit(nameInput.closest('form')!)

    expect(createProfileMutate).toHaveBeenCalledWith({
      body: {
        name: 'Guest',
        avatar_color: '#888888',
        avatar_icon: 'user',
        is_admin: false,
        pin: undefined,
      },
    })

    // Remove PIN & Delete profile (via confirmation dialog)
    fireEvent.click(screen.getByRole('button', { name: /remove pin/i }))
    const removePinBtns = screen.getAllByRole('button', { name: /remove pin/i })
    fireEvent.click(removePinBtns[removePinBtns.length - 1])
    expect(updateProfileMutate).toHaveBeenCalledWith({
      path: { id: 1 },
      body: { clear_pin: true },
    })

    const delButtons = screen.getAllByTitle('Delete profile')
    fireEvent.click(delButtons[0])
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }))
    expect(deleteProfileMutate).toHaveBeenCalledWith({ path: { id: 1 } })

    // Trigger mutation callbacks
    act(() => {
      createProfileOpts?.mutation?.onError?.({ data: { error: 'Profile error' } })
    })
    expect(screen.getByText('Profile error')).toBeInTheDocument()
    act(() => {
      createProfileOpts?.mutation?.onSuccess?.()
      updateProfileOpts?.mutation?.onError?.(new Error('Update err'))
      updateProfileOpts?.mutation?.onSuccess?.()
      deleteProfileOpts?.mutation?.onError?.(new Error('Delete err'))
      deleteProfileOpts?.mutation?.onSuccess?.()
    })
  })
})
