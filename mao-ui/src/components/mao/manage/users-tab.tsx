import { useState } from 'react'
import { Plus, Shield, Trash2, Users } from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { useCreateUser } from '../../../api/generated/hooks/useCreateUser'
import { useDeleteUser } from '../../../api/generated/hooks/useDeleteUser'
import { useGetUsers } from '../../../api/generated/hooks/useGetUsers'
import { useUpdateUser } from '../../../api/generated/hooks/useUpdateUser'

export interface UsersTabProps {
  currentUserId?: number
}

export function UsersTab({ currentUserId }: UsersTabProps) {
  const { data: users = [], refetch: refetchUsers } = useGetUsers()
  const [newUsername, setNewUsername] = useState('')
  const [newUserPassword, setNewUserPassword] = useState('')
  const [newUserIsAdmin, setNewUserIsAdmin] = useState(false)
  const [userError, setUserError] = useState<string | null>(null)

  const createUserMutation = useCreateUser({
    mutation: {
      onSuccess: () => {
        refetchUsers()
        setNewUsername('')
        setNewUserPassword('')
        setNewUserIsAdmin(false)
        setUserError(null)
      },
      onError: (err: any) => {
        setUserError(err?.data?.error || err.message || 'Failed to create user')
      },
    },
  })
  const updateUserMutation = useUpdateUser({
    mutation: {
      onSuccess: () => {
        refetchUsers()
        setUserError(null)
      },
      onError: (err: any) => {
        setUserError(err?.data?.error || err.message || 'Failed to update user')
      },
    },
  })
  const deleteUserMutation = useDeleteUser({
    mutation: {
      onSuccess: () => {
        refetchUsers()
        setUserError(null)
      },
      onError: (err: any) => {
        setUserError(err?.data?.error || err.message || 'Failed to delete user')
      },
    },
  })

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault()
    setUserError(null)
    if (!newUsername.trim() || !newUserPassword) {
      setUserError('Username and password are required')
      return
    }
    createUserMutation.mutate({
      body: {
        username: newUsername.trim(),
        password: newUserPassword,
        is_admin: newUserIsAdmin,
      },
    })
  }

  return (
    <div className="grid grid-cols-1 gap-12 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <h2 className="text-xl font-bold text-zinc-100 flex items-center gap-2">
          <Users className="h-5 w-5 text-violet-400" />
          Existing User Accounts
        </h2>

        {userError && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-400">
            {userError}
          </div>
        )}

        <div className="space-y-3">
          {users.map((u) => (
            <div
              key={u.id}
              className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-foreground font-bold">
                  {u.username[0].toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">{u.username}</span>
                    {u.is_admin ? (
                      <span className="rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold text-violet-300 border border-violet-500/30 flex items-center gap-1">
                        <Shield className="h-3 w-3" /> Admin
                      </span>
                    ) : (
                      <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                        Member
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-500">
                    Created {new Date(u.created_at).toLocaleDateString()}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="cursor-pointer text-xs"
                  disabled={currentUserId === u.id && u.is_admin}
                  title={currentUserId === u.id && u.is_admin ? 'You cannot demote your own administrator account' : undefined}
                  onClick={() =>
                    updateUserMutation.mutate({
                      path: { id: u.id },
                      body: { is_admin: !u.is_admin },
                    })
                  }
                >
                  {u.is_admin ? 'Demote to Member' : 'Promote to Admin'}
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="cursor-pointer text-zinc-500 hover:text-red-400"
                  disabled={currentUserId === u.id}
                  title={currentUserId === u.id ? 'You cannot delete your own account' : 'Delete account'}
                  onClick={() => deleteUserMutation.mutate({ path: { id: u.id } })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-5 shadow-md">
          <h3 className="text-sm font-semibold text-zinc-200">Create New Account</h3>
          <p className="mt-1 text-xs text-zinc-500">
            Add family or household members with optional admin access.
          </p>

          {userError && (
            <div className="mt-3 rounded-lg bg-red-500/10 border border-red-500/30 p-2.5 text-xs text-red-400">
              {userError}
            </div>
          )}

          <form onSubmit={handleCreateUser} className="mt-4 space-y-3">
            <div>
              <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                Username
              </label>
              <Input
                type="text"
                placeholder="e.g. sarah"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="mt-1 bg-zinc-950 border-zinc-800 text-sm text-white"
                required
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                Password
              </label>
              <Input
                type="password"
                placeholder="Create user password"
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                className="mt-1 bg-zinc-950 border-zinc-800 text-sm text-white"
                required
              />
            </div>
            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="is_admin_cb"
                checked={newUserIsAdmin}
                onChange={(e) => setNewUserIsAdmin(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-violet-600 cursor-pointer"
              />
              <label htmlFor="is_admin_cb" className="text-xs text-zinc-300 cursor-pointer">
                Grant Administrator Privileges
              </label>
            </div>
            <Button
              type="submit"
              className="w-full cursor-pointer bg-white text-zinc-900 hover:bg-zinc-200"
              disabled={createUserMutation.isPending}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              {createUserMutation.isPending ? 'Creating...' : 'Create Account'}
            </Button>
          </form>
        </div>
      </div>
    </div>
  )
}
