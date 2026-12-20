import { useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Film,
  LogIn,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react'
import { Button } from '#components/ui/button'
import { useGetActivity } from '../../../api/generated/hooks/useGetActivity'
import type { ActivityLogItem } from '../../../api/generated/types/ActivityLogItem'

type ActivityEventType = ActivityLogItem['event_type']
type EventFilter = 'all' | ActivityEventType
type ActivitySubTab = 'playback' | 'user'

function formatWatchDuration(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds <= 0) return '0m'
  const hours = Math.floor(totalSeconds / 3600)
  const mins = Math.floor((totalSeconds % 3600) / 60)
  if (hours > 0) {
    return `${hours}h ${mins}m`
  }
  if (mins > 0) {
    return `${mins}m`
  }
  return `${totalSeconds}s`
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString()
}

function formatUserAgentShort(ua?: string | null): string {
  if (!ua) return 'Unknown device'
  if (ua.includes('Web0S') || ua.includes('webOS')) return 'webOS TV'
  const browser = ua.includes('Edg/')
    ? 'Edge'
    : ua.includes('Chrome/')
      ? 'Chrome'
      : ua.includes('Firefox/')
        ? 'Firefox'
        : ua.includes('Safari/')
          ? 'Safari'
          : 'Client'
  const os = ua.includes('Windows')
    ? 'Windows'
    : ua.includes('Mac OS')
      ? 'macOS'
      : ua.includes('Android')
        ? 'Android'
        : ua.includes('Linux')
          ? 'Linux'
          : ''
  return os ? `${browser} on ${os}` : browser
}

const EVENT_META: Record<
  ActivityEventType,
  { label: string; badgeClass: string; icon: typeof LogIn }
> = {
  logged_in: {
    label: 'Logged In',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    icon: LogIn,
  },
  started_playing: {
    label: 'Started Playing',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    icon: Play,
  },
  stopped_playing: {
    label: 'Stopped Playing',
    badgeClass: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/40',
    icon: Square,
  },
  playback_error: {
    label: 'Playback Error',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    icon: AlertTriangle,
  },
}

const FILTER_OPTIONS: Array<{ value: EventFilter; label: string }> = [
  { value: 'all', label: 'All Events' },
  { value: 'logged_in', label: 'Logged In' },
  { value: 'started_playing', label: 'Started Playing' },
  { value: 'stopped_playing', label: 'Stopped Playing' },
  { value: 'playback_error', label: 'Playback Errors' },
]

export function ActivityTab() {
  const [subTab, setSubTab] = useState<ActivitySubTab>('playback')
  const [eventFilter, setEventFilter] = useState<EventFilter>('all')

  const { data, isLoading, isFetching, refetch } = useGetActivity(
    {
      query: {
        event_type: eventFilter === 'all' ? undefined : eventFilter,
        limit: 100,
        offset: 0,
      },
    },
    {
      query: {
        refetchInterval: 15000,
      },
    }
  )

  const summary = data?.summary
  const titleStats = data?.title_stats ?? []
  const logs = data?.logs ?? []

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Server Activity &amp; Playback Stats</h2>
          <p className="text-sm text-zinc-400">
            Mao-wide title playback statistics and user session logs.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="cursor-pointer border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
        >
          <RefreshCw className={`mr-2 h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* Sub-tabs: Playback vs User */}
      <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-3">
        <Button
          variant={subTab === 'playback' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setSubTab('playback')}
          className="cursor-pointer"
        >
          <Play className="mr-2 h-4 w-4" />
          Playback
        </Button>
        <Button
          variant={subTab === 'user' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setSubTab('user')}
          className="cursor-pointer"
        >
          <Activity className="mr-2 h-4 w-4" />
          User{data?.total_logs !== undefined ? ` (${data.total_logs})` : ''}
        </Button>
      </div>

      {subTab === 'playback' ? (
        <>
          {/* Mao-level Summary Cards */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Play className="h-3.5 w-3.5 text-emerald-400" />
            <span>Total Plays</span>
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {summary?.total_plays ?? 0}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Clock className="h-3.5 w-3.5 text-amber-400" />
            <span>Streamed Time</span>
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {formatWatchDuration(summary?.total_watch_seconds ?? 0)}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" />
            <span>Reached End</span>
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {summary?.completed_plays ?? 0}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Film className="h-3.5 w-3.5 text-violet-400" />
            <span>Unique Titles</span>
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {summary?.unique_titles ?? 0}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
            <span>Playback Errors</span>
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {summary?.error_count ?? 0}
          </div>
        </div>
      </div>

      {/* Title Playback Stats */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-white">Title Playback Stats</h3>
        {isLoading ? (
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6 text-sm text-zinc-400">
            Loading playback stats...
          </div>
        ) : titleStats.length === 0 ? (
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6 text-sm text-zinc-400">
            No playback history recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-zinc-800/80 bg-zinc-900/40">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-800/80 bg-zinc-900/70 text-xs uppercase text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-4 py-3 font-medium">Plays</th>
                  <th className="px-4 py-3 font-medium">Reached End</th>
                  <th className="px-4 py-3 font-medium">Streamed</th>
                  <th className="px-4 py-3 font-medium">Errors</th>
                  <th className="px-4 py-3 font-medium">Last Played</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {titleStats.map((st) => (
                  <tr key={st.movie_id} className="hover:bg-zinc-900/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {st.poster_url ? (
                          <img
                            src={st.poster_url}
                            alt={st.title}
                            className="h-11 w-8 shrink-0 rounded object-cover bg-zinc-800"
                          />
                        ) : (
                          <div className="flex h-11 w-8 shrink-0 items-center justify-center rounded bg-zinc-800 text-zinc-500">
                            <Film className="h-4 w-4" />
                          </div>
                        )}
                        <div>
                          <div className="font-medium text-white">{st.title}</div>
                          {st.release_year && (
                            <div className="text-xs text-zinc-400">{st.release_year}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-200">{st.play_count}</td>
                    <td className="px-4 py-3 font-mono text-zinc-200">{st.completed_count}</td>
                    <td className="px-4 py-3 font-mono text-zinc-200">
                      {formatWatchDuration(st.total_watch_seconds)}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {st.error_count > 0 ? (
                        <span className="text-rose-300">{st.error_count}</span>
                      ) : (
                        <span className="text-zinc-500">0</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-400">
                      {formatTimestamp(st.last_played_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </>
      ) : (
        /* User Activity Logs */
        <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-zinc-400" />
            <h3 className="text-base font-semibold text-white">
              User Activity Logs {data?.total_logs !== undefined ? `(${data.total_logs})` : ''}
            </h3>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FILTER_OPTIONS.map((opt) => (
              <Button
                key={opt.value}
                variant={eventFilter === opt.value ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setEventFilter(opt.value)}
                className="cursor-pointer text-xs"
              >
                {opt.label}
              </Button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6 text-sm text-zinc-400">
            Loading user logs...
          </div>
        ) : logs.length === 0 ? (
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6 text-sm text-zinc-400">
            No matching activity logs yet.
          </div>
        ) : (
          <div className="space-y-2">
            {logs.map((log) => {
              const meta = EVENT_META[log.event_type]
              const Icon = meta.icon
              const actor = log.profile_name
                ? `${log.username || 'User'} (${log.profile_name})`
                : log.username || 'Unknown user'

              return (
                <div
                  key={log.id}
                  className="flex flex-col gap-2 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
                      >
                        <Icon className="h-3 w-3" />
                        {meta.label}
                      </span>
                      <span className="text-sm font-medium text-white">{actor}</span>
                      {log.movie_title && (
                        <span className="text-sm text-amber-300">• {log.movie_title}</span>
                      )}
                    </div>

                    {log.details && (
                      <p className="text-xs text-zinc-300 break-words">{log.details}</p>
                    )}

                    {log.user_agent && (
                      <p
                        title={log.user_agent}
                        className="truncate text-xs text-zinc-500"
                      >
                        {formatUserAgentShort(log.user_agent)}
                        {log.ip_address ? ` • ${log.ip_address}` : ''} — {log.user_agent}
                      </p>
                    )}
                  </div>

                  <div className="shrink-0 text-xs text-zinc-400">
                    {formatTimestamp(log.created_at)}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
      )}
    </div>
  )
}
