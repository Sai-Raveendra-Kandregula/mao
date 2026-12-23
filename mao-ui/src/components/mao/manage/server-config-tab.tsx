import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Sliders } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { useGetServerConfig } from '../../../api/generated/hooks/useGetServerConfig'
import { useUpdateServerConfig } from '../../../api/generated/hooks/useUpdateServerConfig'
import { listCollectionsQueryKey } from '../../../api/generated/hooks/useListCollections'

export function ServerConfigTab() {
  const queryClient = useQueryClient()
  const { data: serverConfig, refetch: refetchConfig } = useGetServerConfig()
  const updateConfigMutation = useUpdateServerConfig({
    mutation: {
      onSuccess: () => {
        void refetchConfig()
        void queryClient.invalidateQueries({ queryKey: listCollectionsQueryKey() })
      },
    },
  })
  const [configServerName, setConfigServerName] = useState('')
  const [completionThreshold, setCompletionThreshold] = useState(90)
  const [watchAgainCooldownDays, setWatchAgainCooldownDays] = useState(7)
  const [showSingleItemCollections, setShowSingleItemCollections] = useState(false)
  const [configStatus, setConfigStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  useEffect(() => {
    if (serverConfig) {
      if (serverConfig.server_name) setConfigServerName(serverConfig.server_name)
      if (serverConfig.completion_threshold_percent) {
        setCompletionThreshold(serverConfig.completion_threshold_percent)
      }
      if (serverConfig.watch_again_cooldown_days !== undefined) {
        setWatchAgainCooldownDays(serverConfig.watch_again_cooldown_days)
      }
      if (serverConfig.show_single_item_collections !== undefined) {
        setShowSingleItemCollections(serverConfig.show_single_item_collections)
      }
    }
  }, [serverConfig])

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    setConfigStatus(null)
    try {
      await updateConfigMutation.mutateAsync({
        body: {
          server_name: configServerName.trim() || undefined,
          completion_threshold_percent: Number(completionThreshold),
          watch_again_cooldown_days: Number(watchAgainCooldownDays),
          show_single_item_collections: showSingleItemCollections,
        },
      })
      setConfigStatus({ type: 'success', message: 'Configuration saved successfully!' })
      setTimeout(() => setConfigStatus(null), 3000)
    } catch (err: any) {
      setConfigStatus({
        type: 'error',
        message: err?.data?.error || 'Failed to update configuration',
      })
    }
  }

  return (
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
          <div
            className={cn(
              'mt-4 rounded-lg border p-3 text-xs',
              configStatus.type === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
            )}
          >
            {configStatus.message}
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
              <span className="tabular-nums min-w-[4ch] text-right text-sm font-bold text-violet-400">
                {completionThreshold}%
              </span>
            </div>
            <p className="mt-1 text-xs text-zinc-400">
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
              <span className="tabular-nums min-w-[7ch] text-right text-sm font-bold text-violet-400">
                {watchAgainCooldownDays === 0 ? 'Off' : `${watchAgainCooldownDays} ${watchAgainCooldownDays === 1 ? 'day' : 'days'}`}
              </span>
            </div>
            <p className="mt-1 text-xs text-zinc-400">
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

          <div className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
            <div>
              <label
                htmlFor="show-single-item-collections"
                className="text-xs font-semibold text-zinc-300 uppercase tracking-wider"
              >
                Show Collections with single item
              </label>
              <p className="mt-1 text-xs text-zinc-500">
                Include collections that currently only contain one movie in your library.
              </p>
            </div>
            <button
              id="show-single-item-collections"
              type="button"
              role="switch"
              aria-checked={showSingleItemCollections}
              onClick={() => setShowSingleItemCollections((prev) => !prev)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                showSingleItemCollections
                  ? 'border-violet-400 bg-violet-500'
                  : 'border-zinc-700 bg-zinc-800'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  showSingleItemCollections ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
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
  )
}
