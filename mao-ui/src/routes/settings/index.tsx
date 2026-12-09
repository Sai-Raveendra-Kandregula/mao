import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState, useEffect } from 'react'
import {
  Folder,
  Plus,
  RefreshCw,
  Trash2,
  AlertCircle,
  Search,
  CheckCircle2,
  Film,
  Users,
  User,
  Sliders,
  Shield,
  Lock,
  Unlock,
} from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useGetLibraries } from '../../api/generated/hooks/useGetLibraries'
import { useCreateLibrary } from '../../api/generated/hooks/useCreateLibrary'
import { useDeleteLibrary } from '../../api/generated/hooks/useDeleteLibrary'
import { useGetScanStatus } from '../../api/generated/hooks/useGetScanStatus'
import { useTriggerLibraryScan } from '../../api/generated/hooks/useTriggerLibraryScan'
import { useGetUnmatchedMedia } from '../../api/generated/hooks/useGetUnmatchedMedia'
import { useMatchMediaFile } from '../../api/generated/hooks/useMatchMediaFile'
import { useSearchTmdbMovies } from '../../api/generated/hooks/useSearchTmdbMovies'
import { useGetServerConfig } from '../../api/generated/hooks/useGetServerConfig'
import { useUpdateServerConfig } from '../../api/generated/hooks/useUpdateServerConfig'
import { useGetUsers } from '../../api/generated/hooks/useGetUsers'
import { useCreateUser } from '../../api/generated/hooks/useCreateUser'
import { useUpdateUser } from '../../api/generated/hooks/useUpdateUser'
import { useDeleteUser } from '../../api/generated/hooks/useDeleteUser'
import { useGetProfiles } from '../../api/generated/hooks/useGetProfiles'
import { useCreateProfile } from '../../api/generated/hooks/useCreateProfile'
import { useUpdateProfile } from '../../api/generated/hooks/useUpdateProfile'
import { useDeleteProfile } from '../../api/generated/hooks/useDeleteProfile'
import type { MediaFileItem } from '../../api/generated/types/MediaFileItem'
import type { TmdbSearchResult } from '../../api/generated/types/TmdbSearchResult'
import { useAuth } from '../../context/auth'
import { isWebOS } from '../../lib/platform'
import { cn } from 'cn'

export const Route = createFileRoute('/settings/')({
  component: ManagePage,
})

function formatBytes(bytes: number, decimals = 1) {
  if (bytes === 0) return '0 B'
  const k = 1024
  const dm = decimals < 0 ? 0 : decimals
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i]
}

function formatDuration(seconds?: number | null) {
  if (!seconds || seconds <= 0) return null
  const hrs = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  if (hrs > 0) {
    return `${hrs}h ${mins}m`
  }
  return `${mins}m`
}

function ManagePage() {
  useDocumentTitle('Mao - Server Management')
  const navigate = useNavigate()
  const { user } = useAuth()

  // Guard: non-admins across all devices and all users on WebOS TVs cannot access Settings
  useEffect(() => {
    if (isWebOS() || (user && !user.is_admin)) {
      navigate({ to: '/' })
    }
  }, [user, navigate])

  const [activeTab, setActiveTab] = useState<'libraries' | 'users' | 'profiles' | 'config'>('libraries')

  // Libraries
  const { data: libraries = [], refetch: refetchLibs } = useGetLibraries()
  const createLibraryMutation = useCreateLibrary({
    mutation: {
      onSuccess: () => {
        refetchLibs()
        setNewLibName('')
        setNewLibPath('')
      },
    },
  })
  const deleteLibraryMutation = useDeleteLibrary({
    mutation: {
      onSuccess: () => {
        refetchLibs()
      },
    },
  })

  // Scan Status & Trigger
  const { data: scanStatus, refetch: refetchScanStatus } = useGetScanStatus({
    query: {
      refetchInterval: (query) => (query.state.data?.is_scanning ? 1500 : 8000),
    },
  })
  const triggerScanMutation = useTriggerLibraryScan({
    mutation: {
      onSuccess: () => {
        refetchScanStatus()
      },
    },
  })

  // Unmatched Media
  const { data: unmatchedData, refetch: refetchUnmatched } = useGetUnmatchedMedia({
    query: { limit: 100 },
  })
  const unmatchedFiles = unmatchedData?.items || []
  const totalUnmatched = unmatchedData?.total || 0

  // Manual Matching Modal State
  const [matchingFile, setMatchingFile] = useState<MediaFileItem | null>(null)
  const [searchTitle, setSearchTitle] = useState('')
  const [searchYear, setSearchYear] = useState('')

  // New Library Form State
  const [newLibName, setNewLibName] = useState('')
  const [newLibPath, setNewLibPath] = useState('')

  // Server Config State
  const { data: serverConfig, refetch: refetchConfig } = useGetServerConfig()
  const updateConfigMutation = useUpdateServerConfig({
    mutation: { onSuccess: () => refetchConfig() },
  })
  const [configServerName, setConfigServerName] = useState('')
  const [completionThreshold, setCompletionThreshold] = useState(90)
  const [watchAgainCooldownDays, setWatchAgainCooldownDays] = useState(7)
  const [configStatus, setConfigStatus] = useState<string | null>(null)

  useEffect(() => {
    if (serverConfig) {
      if (serverConfig.server_name) setConfigServerName(serverConfig.server_name)
      if (serverConfig.completion_threshold_percent) {
        setCompletionThreshold(serverConfig.completion_threshold_percent)
      }
      if (serverConfig.watch_again_cooldown_days !== undefined) {
        setWatchAgainCooldownDays(serverConfig.watch_again_cooldown_days)
      }
    }
  }, [serverConfig])

  // User Management State
  const { data: users = [], refetch: refetchUsers } = useGetUsers()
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
  const [newUsername, setNewUsername] = useState('')
  const [newUserPassword, setNewUserPassword] = useState('')
  const [newUserIsAdmin, setNewUserIsAdmin] = useState(false)
  const [userError, setUserError] = useState<string | null>(null)

  // Profile Management State
  const { data: profiles = [], refetch: refetchProfiles } = useGetProfiles()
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
  const [newProfileName, setNewProfileName] = useState('')
  const [newProfilePin, setNewProfilePin] = useState('')
  const [profileError, setProfileError] = useState<string | null>(null)

  const handleOpenMatchModal = (file: MediaFileItem) => {
    setMatchingFile(file)
    setSearchTitle(file.parsed_title || file.file_name)
    setSearchYear(file.parsed_year ? String(file.parsed_year) : '')
  }

  const handleCreateLibrary = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newLibPath.trim() || !newLibName.trim()) return
    createLibraryMutation.mutate({
      body: {
        name: newLibName.trim(),
        path: newLibPath.trim(),
      },
    })
  }

  const handleTriggerScan = (force = false) => {
    triggerScanMutation.mutate({ body: force ? { force: true } : {} })
  }

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    setConfigStatus(null)
    try {
      await updateConfigMutation.mutateAsync({
        body: {
          server_name: configServerName.trim() || undefined,
          completion_threshold_percent: Number(completionThreshold),
          watch_again_cooldown_days: Number(watchAgainCooldownDays),
        },
      })
      setConfigStatus('Configuration saved successfully!')
      setTimeout(() => setConfigStatus(null), 3000)
    } catch (err: any) {
      setConfigStatus(err?.data?.error || 'Failed to update configuration')
    }
  }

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
    <div className="min-h-screen px-6 pt-6 pb-20 text-white md:px-16 lg:px-24">
      {/* Header */}
      <div className="mb-8 flex flex-col justify-between gap-4 border-b border-zinc-800 pb-6 md:flex-row md:items-center">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white md:text-4xl">
            Server Management
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Configure libraries, manage users & profiles, and tune server playback rules.
          </p>
        </div>

        {activeTab === 'libraries' && (
          <div className="flex items-center gap-3">
            <Button
              size="lg"
              variant="outline"
              className="cursor-pointer border-zinc-700 bg-zinc-900/80 hover:border-zinc-500"
              disabled={scanStatus?.is_scanning || triggerScanMutation.isPending}
              onClick={() => handleTriggerScan(false)}
            >
              <RefreshCw
                className={cn(
                  'mr-2 h-4 w-4',
                  (scanStatus?.is_scanning || triggerScanMutation.isPending) && 'animate-spin text-amber-400',
                )}
              />
              {scanStatus?.is_scanning ? 'Scanning Filesystem...' : 'Scan All Libraries'}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="cursor-pointer border-zinc-700 bg-zinc-900/80 hover:border-zinc-500"
              disabled={scanStatus?.is_scanning || triggerScanMutation.isPending}
              onClick={() => handleTriggerScan(true)}
              title="Re-extract local media metadata and chapters for all files"
            >
              <RefreshCw
                className={cn(
                  'mr-2 h-4 w-4',
                  (scanStatus?.is_scanning || triggerScanMutation.isPending) && 'animate-spin text-amber-400',
                )}
              />
              Force Rescan
            </Button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="mb-8 flex items-center gap-2 border-b border-zinc-800/80 pb-3">
        <Button
          variant={activeTab === 'libraries' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setActiveTab('libraries')}
          className="cursor-pointer"
        >
          <Folder className="mr-2 h-4 w-4" />
          Libraries & Media
        </Button>
        <Button
          variant={activeTab === 'users' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setActiveTab('users')}
          className="cursor-pointer"
        >
          <Users className="mr-2 h-4 w-4" />
          User Accounts
        </Button>
        <Button
          variant={activeTab === 'profiles' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setActiveTab('profiles')}
          className="cursor-pointer"
        >
          <User className="mr-2 h-4 w-4" />
          Viewer Profiles
        </Button>
        <Button
          variant={activeTab === 'config' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setActiveTab('config')}
          className="cursor-pointer"
        >
          <Sliders className="mr-2 h-4 w-4" />
          Playback & Config
        </Button>
      </div>

      {/* TAB 1: LIBRARIES & MEDIA */}
      {activeTab === 'libraries' && (
        <>
          {scanStatus?.is_scanning && (
            <div className="mb-8 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 shadow-lg backdrop-blur-md">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <RefreshCw className="h-5 w-5 animate-spin text-amber-400" />
                  <div>
                    <p className="font-semibold text-amber-200">
                      Scanning {scanStatus.current_library || 'Libraries'}...
                    </p>
                    <p className="text-xs text-amber-300/80">
                      Inspecting MediaInfo & matching strict Title + Year against TMDB
                    </p>
                  </div>
                </div>
                <div className="flex gap-4 font-mono text-xs text-zinc-300">
                  <span>Found: {scanStatus.files_found}</span>
                  <span>Scanned: {scanStatus.files_scanned}</span>
                  <span className="text-emerald-400">Matched: {scanStatus.files_matched}</span>
                  <span className="text-amber-400">Unmatched: {scanStatus.files_unmatched}</span>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-12 lg:grid-cols-3">
            {/* Left Column: Configured Libraries (1 col) */}
            <div className="space-y-6">
              <div className="flex items-center gap-2 text-xl font-bold text-zinc-100">
                <Folder className="h-5 w-5 text-amber-400" />
                <h2>Watched Libraries</h2>
              </div>

              <div className="space-y-3">
                {libraries.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 p-6 text-center text-sm text-zinc-500">
                    No library paths configured yet. Add your movie directory below.
                  </div>
                ) : (
                  libraries.map((lib) => (
                    <div
                      key={lib.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 shadow-sm"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <h3 className="font-semibold text-zinc-100">{lib.name}</h3>
                          <p className="mt-1 font-mono text-xs text-zinc-400 break-all">{lib.path}</p>
                        </div>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="cursor-pointer text-zinc-500 hover:text-rose-400"
                          onClick={() => deleteLibraryMutation.mutate({ path: { id: lib.id } })}
                          title="Remove library"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-500">
                        <span className="flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                          Live Watcher Active
                        </span>
                        <span>
                          {lib.last_scanned_at
                            ? `Scanned ${new Date(lib.last_scanned_at).toLocaleTimeString()}`
                            : 'Never scanned'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-5 shadow-md">
                <h3 className="text-sm font-semibold text-zinc-200">Add Watched Directory</h3>
                <p className="mt-1 text-xs text-zinc-500">
                  Provide an absolute path accessible inside the backend environment.
                </p>
                <form onSubmit={handleCreateLibrary} className="mt-4 space-y-3">
                  <div>
                    <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                      Library Name
                    </label>
                    <Input
                      type="text"
                      placeholder="e.g. Movies"
                      value={newLibName}
                      onChange={(e) => setNewLibName(e.target.value)}
                      className="mt-1 bg-zinc-950 border-zinc-800 text-sm text-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">
                      Filesystem Path
                    </label>
                    <Input
                      type="text"
                      placeholder="/mnt/media/movies"
                      value={newLibPath}
                      onChange={(e) => setNewLibPath(e.target.value)}
                      className="mt-1 bg-zinc-950 border-zinc-800 font-mono text-xs text-white"
                      required
                    />
                  </div>
                  <Button
                    type="submit"
                    className="w-full cursor-pointer bg-white text-zinc-900 hover:bg-zinc-200"
                    disabled={createLibraryMutation.isPending}
                  >
                    <Plus className="mr-1.5 h-4 w-4" />
                    Add Directory
                  </Button>
                </form>
              </div>
            </div>

            {/* Right Column: Unmatched Media (2 cols) */}
            <div className="space-y-6 lg:col-span-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xl font-bold text-zinc-100">
                  <AlertCircle className="h-5 w-5 text-amber-400" />
                  <h2>Unmatched Media Files</h2>
                  {totalUnmatched > 0 && (
                    <span className="ml-2 rounded-full bg-amber-400/10 px-2.5 py-0.5 text-xs font-semibold text-amber-400 border border-amber-400/20">
                      {totalUnmatched} pending
                    </span>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="cursor-pointer text-zinc-400 hover:text-white"
                  onClick={() => refetchUnmatched()}
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>

              {unmatchedFiles.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-12 text-center">
                  <CheckCircle2 className="h-10 w-10 text-emerald-400 mb-3" />
                  <h3 className="text-base font-semibold text-zinc-200">Everything Matched</h3>
                  <p className="mt-1 max-w-sm text-xs text-zinc-400">
                    All scanned video files have been linked to metadata on TMDB.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {unmatchedFiles.map((file) => (
                    <div
                      key={file.id}
                      className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 shadow-sm transition-colors hover:border-zinc-700 md:flex-row md:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Film className="h-4 w-4 text-zinc-400 shrink-0" />
                          <span className="font-semibold text-zinc-100 truncate text-sm">
                            {file.parsed_title || file.file_name}
                          </span>
                          {file.parsed_year && (
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400">
                              {file.parsed_year}
                            </span>
                          )}
                        </div>

                        <p className="mt-1 font-mono text-xs text-zinc-500 truncate" title={file.file_path}>
                          {file.file_path}
                        </p>

                        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-400">
                          <span className="rounded bg-zinc-800/80 px-2 py-0.5 border border-zinc-700/50">
                            {formatBytes(file.file_size)}
                          </span>
                          {file.duration_seconds && (
                            <span className="rounded bg-zinc-800/80 px-2 py-0.5 border border-zinc-700/50">
                              {formatDuration(file.duration_seconds)}
                            </span>
                          )}
                          {file.resolution_label && (
                            <span className="rounded bg-zinc-800/80 px-2 py-0.5 border border-zinc-700/50 text-amber-300">
                              {file.resolution_label}
                            </span>
                          )}
                          {file.hdr_format && (
                            <span className="rounded bg-zinc-800/80 px-2 py-0.5 border border-zinc-700/50 text-indigo-300">
                              {file.hdr_format}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 self-start md:self-center">
                        <Button
                          size="sm"
                          className="cursor-pointer bg-white text-zinc-900 hover:bg-zinc-200"
                          onClick={() => handleOpenMatchModal(file)}
                        >
                          <Search className="mr-1.5 h-3.5 w-3.5" />
                          Match Movie
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* TAB 2: USER ACCOUNTS */}
      {activeTab === 'users' && (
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
                      disabled={user?.id === u.id && u.is_admin}
                      title={user?.id === u.id && u.is_admin ? 'You cannot demote your own administrator account' : undefined}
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
                      disabled={user?.id === u.id}
                      title={user?.id === u.id ? 'You cannot delete your own account' : 'Delete account'}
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
      )}

      {/* TAB 3: VIEWER PROFILES */}
      {activeTab === 'profiles' && (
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
                        Individual watch history & continue watching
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
      )}

      {/* TAB 4: CONFIG & PLAYBACK RULES */}
      {activeTab === 'config' && (
        <div className="max-w-xl">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-md">
            <h3 className="text-base font-semibold text-zinc-100 flex items-center gap-2">
              <Sliders className="h-5 w-5 text-violet-400" />
              Server Playback Configuration
            </h3>
            <p className="mt-1 text-xs text-zinc-400">
              Customize global server settings and watch progress completion thresholds.
            </p>

            {configStatus && (
              <div className="mt-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-400">
                {configStatus}
              </div>
            )}

            <form onSubmit={handleSaveConfig} className="mt-6 space-y-5">
              <div>
                <label className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                  Server Name
                </label>
                <Input
                  type="text"
                  value={configServerName}
                  onChange={(e) => setConfigServerName(e.target.value)}
                  placeholder="Mao Media Server"
                  className="mt-1.5 bg-zinc-950 border-zinc-800 text-sm text-white"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                    Watch Completion Threshold
                  </label>
                  <span className="font-mono text-sm font-bold text-violet-400">
                    {completionThreshold}%
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  When video playback passes this percentage, the title is marked as watched/completed and removed from Continue Watching.
                </p>
                <div className="mt-3 flex items-center gap-4">
                  <input
                    type="range"
                    min="50"
                    max="98"
                    step="1"
                    value={completionThreshold}
                    onChange={(e) => setCompletionThreshold(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-violet-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                    Watch Again Cooldown
                  </label>
                  <span className="font-mono text-sm font-bold text-violet-400">
                    {watchAgainCooldownDays === 0 ? 'Off' : `${watchAgainCooldownDays} ${watchAgainCooldownDays === 1 ? 'day' : 'days'}`}
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  Days to wait after completing a movie before it can reappear in the Watch Again section.
                </p>
                <div className="mt-3">
                  <input
                    type="range"
                    min="0"
                    max="60"
                    step="1"
                    value={watchAgainCooldownDays}
                    onChange={(e) => setWatchAgainCooldownDays(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-violet-500"
                  />
                </div>
              </div>

              <Button
                type="submit"
                disabled={updateConfigMutation.isPending}
                className="mt-2 cursor-pointer bg-white text-zinc-900 hover:bg-zinc-200"
              >
                {updateConfigMutation.isPending ? 'Saving...' : 'Save Configuration'}
              </Button>
            </form>
          </div>
        </div>
      )}

      {/* Manual Matching Modal */}
      {matchingFile && (
        <ManualMatchModal
          file={matchingFile}
          initialTitle={searchTitle}
          initialYear={searchYear}
          onClose={() => setMatchingFile(null)}
          onMatched={() => {
            setMatchingFile(null)
            refetchUnmatched()
            refetchLibs()
          }}
        />
      )}
    </div>
  )
}

function ManualMatchModal({
  file,
  initialTitle,
  initialYear,
  onClose,
  onMatched,
}: {
  file: MediaFileItem
  initialTitle: string
  initialYear: string
  onClose: () => void
  onMatched: () => void
}) {
  const [query, setQuery] = useState(initialTitle)
  const [year, setYear] = useState(initialYear)
  const [searchTerm, setSearchTerm] = useState(initialTitle)
  const [searchYearTerm, setSearchYearTerm] = useState(initialYear ? Number(initialYear) : undefined)

  const { data: searchResults = [], isLoading, isFetching } = useSearchTmdbMovies({
    query: {
      query: searchTerm,
      year: searchYearTerm,
    },
  })

  const matchMutation = useMatchMediaFile({
    mutation: {
      onSuccess: () => {
        onMatched()
      },
    },
  })

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (!query.trim()) return
    setSearchTerm(query.trim())
    setSearchYearTerm(year.trim() ? Number(year.trim()) : undefined)
  }

  const handleLinkMovie = (movie: TmdbSearchResult) => {
    matchMutation.mutate({
      path: { id: file.id },
      body: {
        movie_id: movie.id,
      },
    })
  }

  return (
    <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-6 rounded-2xl border-zinc-800 bg-zinc-900/95 text-white shadow-2xl backdrop-blur-xl">
        <DialogHeader className="gap-1 border-b border-zinc-800/80 pb-4">
          <DialogTitle className="text-xl font-bold flex items-center gap-2">
            <Search className="h-5 w-5 text-amber-400" />
            Match Video File with TMDB
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-400 font-mono truncate" title={file.file_name}>
            {file.file_name}
          </DialogDescription>
        </DialogHeader>

        {/* Search Input Bar */}
        <form onSubmit={handleSearch} className="my-4 flex gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
            <Input
              type="text"
              placeholder="Search movie title..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-9 bg-zinc-950 border-zinc-800 text-sm text-white"
            />
          </div>
          <div className="w-24">
            <Input
              type="number"
              placeholder="Year"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="bg-zinc-950 border-zinc-800 text-sm text-white font-mono"
            />
          </div>
          <Button
            type="submit"
            className="cursor-pointer bg-white text-zinc-900 hover:bg-zinc-200"
            disabled={isLoading || isFetching}
          >
            Search
          </Button>
        </form>

        {/* Search Results List */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-1 min-h-60">
          {isLoading || isFetching ? (
            <div className="flex h-48 items-center justify-center text-sm text-zinc-400">
              <RefreshCw className="mr-2 h-4 w-4 animate-spin text-amber-400" />
              Searching TMDB...
            </div>
          ) : searchResults.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center text-zinc-500">
              <Film className="h-8 w-8 text-zinc-600 mb-2" />
              <p className="text-sm">No TMDB movies found for &quot;{query}&quot;.</p>
              <p className="text-xs text-zinc-600 mt-1">Try refining the search title or clearing the year.</p>
            </div>
          ) : (
            searchResults.map((movie) => (
              <div
                key={movie.id}
                className="flex items-start gap-4 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5 transition-colors hover:border-zinc-700"
              >
                <div className="relative aspect-2/3 w-16 shrink-0 overflow-hidden rounded-lg bg-zinc-800">
                  {movie.poster_url ? (
                    <img
                      src={movie.poster_url}
                      alt={movie.title}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                      <Film className="h-5 w-5" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="font-semibold text-zinc-100 text-base">{movie.title}</h4>
                    {movie.release_date && (
                      <span className="text-xs text-zinc-400 shrink-0 font-mono">
                        {movie.release_date.split('-')[0]}
                      </span>
                    )}
                  </div>

                  {movie.original_title && movie.original_title !== movie.title && (
                    <p className="text-xs italic text-zinc-500">{movie.original_title}</p>
                  )}

                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-400">
                    {movie.overview || 'No overview available.'}
                  </p>
                </div>

                <div className="shrink-0 self-center">
                  <Button
                    size="sm"
                    className="cursor-pointer font-medium"
                    disabled={matchMutation.isPending}
                    onClick={() => handleLinkMovie(movie)}
                  >
                    Link Movie
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
