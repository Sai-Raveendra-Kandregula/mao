import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Activity, Film, Folder, Sliders, User, Users } from 'lucide-react'
import z from 'zod'
import { Button } from '#components/ui/button'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { ActivityTab } from '#components/mao/manage/activity-tab'
import { LibrariesTab } from '#components/mao/manage/libraries-tab'
import { LibraryTab, type LibraryFilterSearch } from '#components/mao/manage/library-tab'
import { ManageTitleDetail } from '#components/mao/manage/manage-title-detail'
import { ManageShowDetail } from '#components/mao/manage/manage-show-detail'
import { ProfilesTab } from '#components/mao/manage/profiles-tab'
import { ServerConfigTab } from '#components/mao/manage/server-config-tab'
import { UsersTab } from '#components/mao/manage/users-tab'
import { useDocumentTitle } from '#hooks/use-document-title'
import { isWebOS } from '#lib/platform'
import { useGetScanStatus } from '../../api/generated/hooks/useGetScanStatus'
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
  tab: z.enum(['libraries', 'library', 'users', 'profiles', 'config', 'activity']).optional(),
  q: z.string().optional(),
  sort: z.enum(['recently_added', 'recently_released', 'rating', 'title_asc', 'title_desc']).optional(),
  genre: stringArrayParam,
  has_chapters: boolParam,
  has_credits: boolParam,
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
  title_id: z.coerce.number().optional(),
  item_type: z.enum(['movie', 'show']).optional(),
})

type ManageTabKey = 'libraries' | 'library' | 'users' | 'profiles' | 'config' | 'activity'

export const Route = createFileRoute('/settings/')({
  validateSearch: manageSearchSchema,
  component: ManagePage,
})

function ManagePage() {
  useDocumentTitle('Mao - Server Management')
  const navigate = useNavigate()
  const search = Route.useSearch()
  const { tab, title_id: selectedTitleId, item_type: selectedItemType, ...libraryFilters } = search
  const activeTab: ManageTabKey = tab || 'libraries'
  const { user } = useAuth()

  // Guard: non-admins across all devices and all users on WebOS TVs cannot access Settings
  useEffect(() => {
    if (isWebOS() || (user && !user.is_admin)) {
      void navigate({ to: '/' })
    }
  }, [user, navigate])

  const setActiveTab = (nextTab: ManageTabKey) => {
    void navigate({
      to: '.',
      search: (prev) => ({
        ...(nextTab === 'library' ? prev : {}),
        ...(nextTab === 'libraries' ? {} : { tab: nextTab }),
      }),
      replace: true,
    })
  }

  const updateLibraryFilters = (updater: (prev: LibraryFilterSearch) => LibraryFilterSearch) => {
    void navigate({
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
      resetScroll: false,
    })
  }

  const { data: scanStatus, refetch: refetchScanStatus } = useGetScanStatus({
    query: {
      refetchInterval: (query) => (query.state.data?.is_scanning ? 1500 : 8000),
    },
  })

  return (
    <div className="flex h-[calc(100vh-6rem)] flex-col overflow-hidden px-6 pt-8 text-white md:px-16">
      {/* Tabs */}
      <div className="mb-6 flex shrink-0 flex-wrap items-center gap-2 border-b border-zinc-800/80 pb-3">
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
        <Button
          variant={activeTab === 'activity' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setActiveTab('activity')}
          className="cursor-pointer"
        >
          <Activity className="mr-2 h-4 w-4" />
          Activity
        </Button>
      </div>

      {activeTab === 'library' ? (
        <div className="min-h-0 flex-1 overflow-hidden pb-6">
          {selectedTitleId ? (
            selectedItemType === 'show' ? (
              <ManageShowDetail
                showId={selectedTitleId}
                onBack={() => {
                  void navigate({
                    to: '.',
                    search: (prev) => {
                      const { title_id: _removed, item_type: _type, ...rest } = prev
                      return rest
                    },
                  })
                }}
              />
            ) : (
              <ManageTitleDetail
                titleId={selectedTitleId}
                onBack={() => {
                  void navigate({
                    to: '.',
                    search: (prev) => {
                      const { title_id: _removed, item_type: _type, ...rest } = prev
                      return rest
                    },
                  })
                }}
              />
            )
          ) : (
            <LibraryTab
              filters={libraryFilters}
              onUpdateFilters={updateLibraryFilters}
              onGoToLibraries={() => setActiveTab('libraries')}
              onSelectMovie={(id) => {
                void navigate({
                  to: '.',
                  search: (prev) => ({
                    ...prev,
                    title_id: id,
                    item_type: undefined,
                  }),
                })
              }}
              onSelectShow={(id) => {
                void navigate({
                  to: '.',
                  search: (prev) => ({
                    ...prev,
                    title_id: id,
                    item_type: 'show',
                  }),
                })
              }}
            />
          )}
        </div>
      ) : (
        <MaoScrollArea className="min-h-0 flex-1" contentClassName="pb-12">
          {activeTab === 'libraries' && <LibrariesTab scanStatus={scanStatus} onScanTriggered={refetchScanStatus} />}
          {activeTab === 'users' && <UsersTab currentUserId={user?.id} />}
          {activeTab === 'profiles' && <ProfilesTab />}
          {activeTab === 'config' && <ServerConfigTab />}
          {activeTab === 'activity' && <ActivityTab />}
        </MaoScrollArea>
      )}
    </div>
  )
}
