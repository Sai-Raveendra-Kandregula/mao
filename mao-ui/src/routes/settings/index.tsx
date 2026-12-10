import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Film, Folder, RefreshCw, Sliders, User, Users } from 'lucide-react'
import z from 'zod'
import { Button } from '#components/ui/button'
import { LibrariesTab } from '#components/mao/manage/libraries-tab'
import { LibraryTab, type LibraryFilterSearch } from '#components/mao/manage/library-tab'
import { ProfilesTab } from '#components/mao/manage/profiles-tab'
import { ServerConfigTab } from '#components/mao/manage/server-config-tab'
import { UsersTab } from '#components/mao/manage/users-tab'
import { useDocumentTitle } from '#hooks/use-document-title'
import { isWebOS } from '#lib/platform'
import { cn } from 'cn'
import { useGetScanStatus } from '../../api/generated/hooks/useGetScanStatus'
import { useTriggerLibraryScan } from '../../api/generated/hooks/useTriggerLibraryScan'
import { useAuth } from '../../context/auth'

const stringArrayParam = z.preprocess((val) => {
  if (Array.isArray(val)) {
    const cleaned = val.filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    return cleaned.length > 0 ? cleaned : undefined
  }
  if (typeof val === 'string' && val.trim() !== '') {
    return val.split(',').map((s) => s.trim()).filter(Boolean)
  }
  return undefined
}, z.array(z.string()).optional())

const boolParam = z.preprocess((val) => {
  if (val === true || val === 'true') return true
  if (val === false || val === 'false') return false
  return undefined
}, z.boolean().optional())

const manageSearchSchema = z.object({
  tab: z.enum(['libraries', 'library', 'users', 'profiles', 'config']).optional(),
  q: z.string().optional(),
  sort: z.enum(['recently_added', 'recently_released', 'rating', 'title_asc', 'title_desc']).optional(),
  genre: stringArrayParam,
  has_chapters: boolParam,
  has_subs: boolParam,
  multi_audio: boolParam,
  multiple_files: boolParam,
  dolby_vision: boolParam,
  container: stringArrayParam,
  resolution: stringArrayParam,
  hdr: stringArrayParam,
  video_codec: stringArrayParam,
  audio_format: stringArrayParam,
  audio_channels: stringArrayParam,
  audio_lang: stringArrayParam,
  sub_lang: stringArrayParam,
  watch_status: z.enum(['unwatched', 'in_progress', 'watched']).optional(),
  decade: stringArrayParam,
  min_rating: z.coerce.number().optional(),
})

type ManageTabKey = 'libraries' | 'library' | 'users' | 'profiles' | 'config'

export const Route = createFileRoute('/settings/')({
  validateSearch: manageSearchSchema,
  component: ManagePage,
})

function ManagePage() {
  useDocumentTitle('Mao - Server Management')
  const navigate = useNavigate()
  const search = Route.useSearch()
  const { tab, ...libraryFilters } = search
  const activeTab: ManageTabKey = tab || 'libraries'
  const { user } = useAuth()

  // Guard: non-admins across all devices and all users on WebOS TVs cannot access Settings
  useEffect(() => {
    if (isWebOS() || (user && !user.is_admin)) {
      navigate({ to: '/' })
    }
  }, [user, navigate])

  const setActiveTab = (nextTab: ManageTabKey) => {
    navigate({
      to: '.',
      search: (prev) => ({
        ...(nextTab === 'library' ? prev : {}),
        ...(nextTab === 'libraries' ? {} : { tab: nextTab }),
      }),
      replace: true,
    })
  }

  const updateLibraryFilters = (updater: (prev: LibraryFilterSearch) => LibraryFilterSearch) => {
    navigate({
      to: '.',
      search: (prev) => {
        const { tab: _tab, ...currentFilters } = prev as typeof search
        const nextFilters = updater(currentFilters)
        return {
          tab: 'library' as const,
          ...nextFilters,
        }
      },
      replace: true,
    })
  }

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

  const handleTriggerScan = (force = false) => {
    triggerScanMutation.mutate({ body: force ? { force: true } : {} })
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
            Configure libraries, manage users &amp; profiles, and tune server playback rules.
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
          Libraries &amp; Media
        </Button>
        <Button
          variant={activeTab === 'library' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setActiveTab('library')}
          className="cursor-pointer"
        >
          <Film className="mr-2 h-4 w-4" />
          Library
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
          Playback &amp; Config
        </Button>
      </div>

      {activeTab === 'libraries' && <LibrariesTab scanStatus={scanStatus} />}
      {activeTab === 'library' && (
        <LibraryTab
          filters={libraryFilters}
          onUpdateFilters={updateLibraryFilters}
          onGoToLibraries={() => setActiveTab('libraries')}
        />
      )}
      {activeTab === 'users' && <UsersTab currentUserId={user?.id} />}
      {activeTab === 'profiles' && <ProfilesTab />}
      {activeTab === 'config' && <ServerConfigTab />}
    </div>
  )
}
