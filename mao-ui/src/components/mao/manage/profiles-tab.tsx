import { useState } from 'react'
import { Lock, Plus, Trash2, Unlock, User } from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { useCreateProfile } from '../../../api/generated/hooks/useCreateProfile'
import { useDeleteProfile } from '../../../api/generated/hooks/useDeleteProfile'
import { useGetProfiles } from '../../../api/generated/hooks/useGetProfiles'
import { useUpdateProfile } from '../../../api/generated/hooks/useUpdateProfile'

export function ProfilesTab() {
  const { data: profiles = [], refetch: refetchProfiles } = useGetProfiles()
  const [newProfileName, setNewProfileName] = useState('')
  const [newProfilePin, setNewProfilePin] = useState('')
  const [profileError, setProfileError] = useState<string | null>(null)

  const createProfileMutation = useCreateProfile({
    mutation: {
      onSuccess: () => {
        refetchProfiles()
        setNewProfileName('')
        setNewProfilePin('')
        setProfileError(null)
      },
      onError: (err: any) => {
        setProfileError(err?.data?.error || err.message || 'Failed to create profile')
      },
    },
  })
  const updateProfileMutation = useUpdateProfile({ mutation: { onSuccess: () => refetchProfiles() } })
  const deleteProfileMutation = useDeleteProfile({ mutation: { onSuccess: () => refetchProfiles() } })

  const handleCreateProfile = (e: React.FormEvent) => {
    e.preventDefault()
    setProfileError(null)
    if (!newProfileName.trim()) {
      setProfileError('Profile name is required')
      return
    }
    createProfileMutation.mutate({
      body: {
        name: newProfileName.trim(),
        avatar_color: '#888888',
        avatar_icon: 'user',
        is_admin: false,
        pin: newProfilePin.trim() ? newProfilePin.trim() : undefined,
      },
    })
  }

  return (
    <div className="grid grid-cols-1 gap-12 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <h2 className="text-xl font-bold text-zinc-100 flex items-center gap-2">
          <User className="h-5 w-5 text-violet-400" />
          Viewer Profiles
        </h2>

        <div className="space-y-3">
          {profiles.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-foreground font-bold text-lg">
                  {p.name ? p.name[0].toUpperCase() : 'P'}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">{p.name}</span>
                    {p.has_pin ? (
                      <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 border border-amber-500/30 flex items-center gap-1">
                        <Lock className="h-3 w-3" /> PIN Protected
                      </span>
                    ) : (
                      <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-400 flex items-center gap-1">
                        <Unlock className="h-3 w-3" /> Open
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-500">
                    Individual watch history &amp; continue watching
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {p.has_pin && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="cursor-pointer text-xs"
                    onClick={() =>
                      updateProfileMutation.mutate({
                        path: { id: p.id },
                        body: { clear_pin: true },
                      })
                    }
                  >
                    Remove PIN
                  </Button>
                )}
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="cursor-pointer text-zinc-500 hover:text-red-400"
                  onClick={() => deleteProfileMutation.mutate({ path: { id: p.id } })}
                  title="Delete profile"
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
          <h3 className="text-sm font-semibold text-zinc-200">Create New Profile</h3>
          <p className="mt-1 text-xs text-zinc-500">
            Each profile maintains separate watch progress and resume positions.
          </p>

          {profileError && (
            <div className="mt-3 rounded-lg bg-red-500/10 border border-red-500/30 p-2.5 text-xs text-red-400">
              {profileError}
            </div>
          )}

          <form onSubmit={handleCreateProfile} className="mt-4 space-y-3">
            <div>
              <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                Profile Name
              </label>
              <Input
                type="text"
                placeholder="e.g. Kids"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                className="mt-1 bg-zinc-950 border-zinc-800 text-sm text-white"
                required
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                Optional 4-digit PIN
              </label>
              <Input
                type="password"
                maxLength={4}
                placeholder="e.g. 1234"
                value={newProfilePin}
                onChange={(e) => setNewProfilePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="mt-1 bg-zinc-950 border-zinc-800 text-sm text-white tracking-widest text-center"
              />
            </div>
            <Button
              type="submit"
              className="w-full cursor-pointer bg-white text-zinc-900 hover:bg-zinc-200"
              disabled={createProfileMutation.isPending}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              {createProfileMutation.isPending ? 'Creating...' : 'Create Profile'}
            </Button>
          </form>
        </div>
      </div>
    </div>
  )
}
