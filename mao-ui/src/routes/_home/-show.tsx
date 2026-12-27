import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { setPlaybackMediaId } from '../../utils/playback-helpers'
import { Check, PlayIcon, PlusIcon, Tv } from 'lucide-react'
import { OverlayContainer } from '#components/mao/overlay-container'
import { MaoScrollArea, useMaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { CastCarousel, CrewCarousel } from '#components/mao/cast-carousel'
import { FocusableCard } from '#components/mao/focusable-div'
import { FocusingButton } from '#components/focus-btn'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useIsWebOS } from '#lib/platform'
import { useGetShowById } from '../../api/generated/hooks/useGetShowById'
import { useGetShowSeason } from '../../api/generated/hooks/useGetShowSeason'
import { useAddShowToWatchlist } from '../../api/generated/hooks/useAddShowToWatchlist'
import { useRemoveShowFromWatchlist } from '../../api/generated/hooks/useRemoveShowFromWatchlist'
import type { ShowDetails } from '../../api/generated/types/ShowDetails'
import type { EpisodeDetails } from '../../api/generated/types/EpisodeDetails'
import {
  FocusContext,
  SpatialNavigation,
  canGoBackInApp,
  doesFocusableExist,
  markNavigatingBack,
  setFocus,
  useFocusable,
} from '#lib/spatial-navigation'
import { cn } from 'cn'

// function formatEpCode(season: number, episode: number): string {
//   return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`
// }
function formatEpFull(season: number, episode: number): string {
  return `Season ${String(season)}, Episode ${String(episode)}`
}

function ShowHero({
  show,
  firstPlayableEp,
  onPlay,
  onToggleWatchlist,
  watchlistPending,
  onHeroFocus,
}: {
  show: ShowDetails
  firstPlayableEp?: number
  onPlay: (episodeId: number, mediaFileId?: number) => void
  onToggleWatchlist: () => void
  watchlistPending: boolean
  onHeroFocus?: () => void
}) {
  const isTV = useIsWebOS()
  const outerScroll = useMaoScrollArea()
  const { ref: actionsRef, focusKey: actionsFocusKey } = useFocusable({
    focusKey: 'SHOW_ACTIONS',
    focusable: false,
    trackChildren: true,
    saveLastFocusedChild: true,
    preferredChildFocusKey: firstPlayableEp ? 'SHOW_ACTION_PLAY' : 'SHOW_ACTION_WATCHLIST',
    onFocus: () => {
      onHeroFocus?.()
      requestAnimationFrame(() => outerScroll?.scrollToTop())
    },
  })

  const handleActionArrow = (direction: string) => {
    if (direction === 'down') {
      if (doesFocusableExist('SHOW_SEASONS')) {
        void setFocus('SHOW_SEASONS')
        return false
      }
      if (doesFocusableExist('SHOW_EPISODES')) {
        void setFocus('SHOW_EPISODES')
        return false
      }
    }
    if (direction === 'up' && doesFocusableExist('SHOW_NAV_BACK')) {
      void setFocus('SHOW_NAV_BACK')
      return false
    }
    return true
  }

  useEffect(() => {
    const target = 'SHOW_ACTION_PLAY'
    const t = setTimeout(() => {
      SpatialNavigation.updateAllLayouts()
      if (doesFocusableExist(target)) {
        void setFocus(target)
      }
    }, 50)
    return () => clearTimeout(t)
  }, [show.id])

  const metaParts: string[] = []
  if (show.first_air_date) metaParts.push(show.first_air_date.slice(0, 4))
  if (show.number_of_seasons) {
    metaParts.push(
      `${show.number_of_seasons} ${show.number_of_seasons === 1 ? 'Season' : 'Seasons'}`,
    )
  }
  if (show.genres.length) {
    metaParts.push(show.genres.slice(0, 2).join(' • '))
  }

  return (
    <div data-show-hero="true" className="relative h-[90vh] min-h-0 w-full overflow-hidden">
      <div className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden">
        {show.images?.backdrop_url ? (
          <img
            src={show.images.backdrop_url}
            alt={show.name}
            style={{ objectPosition: 'top center' }}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-4 text-center">
            <Tv className="h-10 w-10 text-zinc-600" />
            <span className="mt-2 text-xs font-medium text-zinc-400">{show.name}</span>
          </div>
        )}
        <div
          className={cn(
            'pointer-events-none absolute inset-0',
            isTV ? 'bg-black/60' : 'bg-black/40',
          )}
        />
      </div>
      <div className="pointer-events-none absolute top-0 h-full w-full bg-linear-to-t from-popover via-popover/75 via-45% to-75% to-transparent translate-z-0" />

      <div className="absolute top-0 h-full w-full">
        <div className="mx-auto flex h-full max-w-500 flex-col items-center justify-end gap-4 p-16">
          <div className="flex h-36 w-full items-center justify-center">
            {show.images?.logo_url ? (
              <img
                src={show.images.logo_url}
                alt={show.name}
                className="max-h-36 max-w-md object-contain drop-shadow-[0_4px_24px_rgba(0,0,0,0.85)]"
              />
            ) : (
              <h1 className="line-clamp-2 max-w-2xl text-center text-5xl font-semibold drop-shadow-lg">
                {show.name}
              </h1>
            )}
          </div>

          <div className="flex min-h-6 items-center justify-center gap-2 text-foreground tabular-nums">
            {show.status && (
              <>
                <span className="rounded-sm border border-foreground/70 px-2 py-px text-sm font-semibold text-foreground">
                  {show.status}
                </span>
                {metaParts.length > 0 && ' • '}
              </>
            )}
            <span>{metaParts.join(' • ')}</span>
          </div>

          <div
            className={cn(
              'flex w-full gap-10',
              show.cast.length > 0 ? 'max-w-6xl justify-between' : 'max-w-2xl justify-center',
            )}
          >
            <div className="flex max-w-2xl flex-1 flex-col items-center justify-center gap-5">
              <p className="line-clamp-4 min-h-16 max-w-full leading-8 text-foreground">
                {show.overview}
              </p>
            </div>
            {show.cast.length > 0 && (
              <div className="flex max-w-xl min-h-12 flex-col justify-center gap-2 self-center">
                <div>
                  <span className="text-zinc-300">Starring </span>
                  {show.cast
                    .slice(0, Math.min(3, show.cast.length))
                    .map((c) => c.name)
                    .join(', ')}
                </div>
              </div>
            )}
          </div>

          <FocusContext.Provider value={actionsFocusKey}>
            <div
              ref={actionsRef}
              className="flex w-full items-center justify-center pt-4 *:scroll-my-4"
            >
              <div
                className={cn(
                  'flex w-full flex-wrap items-center justify-center gap-4',
                  show.cast.length > 0 ? 'max-w-6xl' : 'max-w-2xl',
                )}
              >
                <div className="flex flex-wrap items-center justify-center gap-4 *:cursor-pointer [&>button]:hover:scale-105">
                  <FocusingButton
                    focusKey="SHOW_ACTION_PLAY"
                    focusOnMount
                    size="lg"
                    onFocus={() => {
                      onHeroFocus?.()
                    }}
                    onArrowPress={handleActionArrow}
                    blockScrollPosition="end"
                    onClick={() => {
                      if (firstPlayableEp) {
                        onPlay(firstPlayableEp, show.next_up?.media_file_id ?? undefined)
                      }
                    }
                    }
                  >
                    <PlayIcon className="fill-current" />{' '}
                    {show.next_up
                      ? (show.next_up.position_seconds ?? 0) > 0
                        ? `Continue Watching · ${formatEpFull(show.next_up.season_number, show.next_up.episode_number)}`
                        : `Play ${formatEpFull(show.next_up.season_number, show.next_up.episode_number)}`
                      : 'Play'}
                  </FocusingButton>
                </div>

                <div className="flex items-center justify-center gap-4 *:cursor-pointer [&>button]:hover:scale-105">
                  <FocusingButton
                    focusKey="SHOW_ACTION_WATCHLIST"
                    size="icon-lg"
                    variant="outline"
                    onFocus={() => {
                      onHeroFocus?.()
                    }}
                    onArrowPress={handleActionArrow}
                    aria-pressed={Boolean(show.in_watchlist)}
                    aria-label={show.in_watchlist ? 'Remove from Watchlist' : 'Add to Watchlist'}
                    disabled={watchlistPending}
                    onClick={onToggleWatchlist}
                    blockScrollPosition="end"
                  >
                    {show.in_watchlist ? <Check className="text-emerald-400" /> : <PlusIcon />}
                  </FocusingButton>
                </div>
              </div>
            </div>
          </FocusContext.Provider>
        </div>
      </div>
    </div>
  )
}

function ShowSeasonsRow({
  seasons,
  selectedSeason,
  onSelectSeason,
  onSectionFocus,
}: {
  seasons: ShowDetails['seasons']
  selectedSeason: number
  onSelectSeason: (n: number) => void
  onSectionFocus?: () => void
}) {
  const { ref, focusKey } = useFocusable({
    focusKey: 'SHOW_SEASONS',
    focusable: false,
    trackChildren: true,
    saveLastFocusedChild: true,
    preferredChildFocusKey: `SHOW_SEASON_${selectedSeason}`,
    onFocus: onSectionFocus,
  })

  const handleSeasonArrow = (direction: string, idx: number) => {
    if (direction === 'right' && doesFocusableExist('SHOW_EPISODES')) {
      void setFocus('SHOW_EPISODES')
      return false
    }
    if (direction === 'up' && idx === 0 && doesFocusableExist('SHOW_ACTIONS')) {
      void setFocus('SHOW_ACTIONS')
      return false
    }
    if (direction === 'down' && idx === seasons.length - 1) {
      if (doesFocusableExist('TITLE_CAST_SECTION')) {
        void setFocus('TITLE_CAST_SECTION')
        return false
      }
      if (doesFocusableExist('TITLE_CREW_SECTION')) {
        void setFocus('TITLE_CREW_SECTION')
        return false
      }
    }
    return true
  }

  return (
    <FocusContext.Provider value={focusKey}>
      <MaoScrollArea className="h-full w-full">
        <div ref={ref} className="flex flex-col gap-2 p-2.5">
          <h2 className="mb-4 shrink-0 text-xl font-bold tracking-tight text-white md:text-2xl">
            Episodes
          </h2>
          {seasons.map((sn, idx) => {
            const active = selectedSeason === sn.season_number
            return (
              <FocusableCard
                key={sn.id}
                focusKey={`SHOW_SEASON_${sn.season_number}`}
                onEnterPress={() => onSelectSeason(sn.season_number)}
                onArrowPress={(dir) => handleSeasonArrow(dir, idx)}
                onFocus={onSectionFocus}
                focusRing={true}
                className="rounded-lg hover:scale-[1.02]! focus:scale-[1.02]! data-[focused=true]:scale-[1.02]! data-[focused=true]:bg-white/15"
              >
                <div
                  onClick={() => onSelectSeason(sn.season_number)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3 transition-colors',
                    active
                      ? 'bg-white/15 text-white font-semibold'
                      : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100',
                  )}
                >
                  <span className="truncate text-sm">{sn.name || `Season ${sn.season_number}`}</span>
                  {sn.episode_count > 0 && (
                    <span className="shrink-0 text-xs text-zinc-400 tabular-nums">
                      {sn.episode_count}
                    </span>
                  )}
                </div>
              </FocusableCard>
            )
          })}
        </div>
      </MaoScrollArea>
    </FocusContext.Provider>
  )
}

function ShowEpisodesGrid({
  episodes,
  onPlayEpisode,
  onSectionFocus,
}: {
  episodes: EpisodeDetails[]
  onPlayEpisode: (episodeId: number, mediaFileId?: number) => void
  onSectionFocus?: () => void
}) {
  const { ref, focusKey } = useFocusable({
    focusKey: 'SHOW_EPISODES',
    focusable: false,
    trackChildren: true,
    saveLastFocusedChild: true,
    preferredChildFocusKey: episodes[0] ? `SHOW_EP_${episodes[0].id}` : undefined,
    onFocus: onSectionFocus,
  })

  const handleEpisodeArrow = (direction: string, idx: number) => {
    if (direction === 'left' && doesFocusableExist('SHOW_SEASONS')) {
      void setFocus('SHOW_SEASONS')
      return false
    }
    if (direction === 'up') {
      if (idx > 0) {
        void setFocus(`SHOW_EP_${episodes[idx - 1].id}`)
        return false
      }
      if (doesFocusableExist('SHOW_ACTIONS')) {
        void setFocus('SHOW_ACTIONS')
        return false
      }
    }
    if (direction === 'down') {
      if (idx < episodes.length - 1) {
        void setFocus(`SHOW_EP_${episodes[idx + 1].id}`)
        return false
      }
      if (doesFocusableExist('TITLE_CAST_SECTION')) {
        void setFocus('TITLE_CAST_SECTION')
        return false
      }
      if (doesFocusableExist('TITLE_CREW_SECTION')) {
        void setFocus('TITLE_CREW_SECTION')
        return false
      }
    }
    return true
  }

  return (
    <FocusContext.Provider value={focusKey}>
      <MaoScrollArea className="h-full w-full" contentClassName='py-8 px-8'>
        <div ref={ref} className="flex flex-col gap-3 p-2.5">
          {episodes.map((ep, idx) => {
            const playable = ep.media_files.length > 0
            const playEp = () => {
              if (playable) onPlayEpisode(ep.id, ep.media_files[0].id)
            }
            return (
              <FocusableCard
                key={ep.id}
                focusKey={`SHOW_EP_${ep.id}`}
                onEnterPress={playEp}
                onArrowPress={(dir) => handleEpisodeArrow(dir, idx)}
                onFocus={onSectionFocus}
                focusRing={true}
                className="rounded-xl hover:scale-[1.01]! focus:scale-[1.01]! data-[focused=true]:scale-[1.01]!"
              >
                <div
                  onClick={playEp}
                  className={cn(
                    'group flex gap-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3.5 transition-all',
                    playable ? 'cursor-pointer hover:border-zinc-600 hover:bg-zinc-900' : 'opacity-45',
                  )}
                >
                  <div className="relative aspect-video w-44 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                    {ep.still_url ? (
                      <img
                        src={ep.still_url}
                        alt={ep.name}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-zinc-600">
                        <Tv className="h-6 w-6" />
                      </div>
                    )}
                    {ep.watch_progress?.completed && (
                      <div className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-emerald-500 text-black shadow">
                        <Check className="size-3 stroke-[3]" />
                      </div>
                    )}
                    {ep.watch_progress &&
                      !ep.watch_progress.completed &&
                      ep.watch_progress.position_seconds > 0 &&
                      ep.watch_progress.duration_seconds > 0 && (
                        <div className="absolute right-0 bottom-0 left-0 h-1 bg-black/60">
                          <div
                            className="h-full bg-white"
                            style={{
                              width: `${Math.min(100, Math.round((ep.watch_progress.position_seconds / ep.watch_progress.duration_seconds) * 100))}%`,
                            }}
                          />
                        </div>
                      )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5 py-0.5">
                    <span className='inline-flex gap-2 items-baseline'>
                      <h3 className="truncate text-base font-semibold text-white">
                        {ep.episode_number}. {ep.name}
                      </h3>
                      {ep.runtime > 0 && (
                        <span className="text-xs text-zinc-400 tabular-nums">{ep.runtime}m</span>
                      )}
                    </span>
                    {/* <div className="flex items-center justify-start gap-2">
                    </div> */}
                    <p className="text-sm leading-relaxed text-zinc-400 line-clamp-2">
                      {ep.overview}
                    </p>
                  </div>
                </div>
              </FocusableCard>
            )
          })}
        </div>
      </MaoScrollArea>
    </FocusContext.Provider>
  )
}

function ShowEpisodesSection({
  seasons,
  selectedSeason,
  onSelectSeason,
  isSeasonLoading,
  episodes,
  onPlayEpisode,
  inEpisodesRef,
  onLeaveHero,
}: {
  seasons: ShowDetails['seasons']
  selectedSeason: number
  onSelectSeason: (n: number) => void
  isSeasonLoading: boolean
  episodes: EpisodeDetails[]
  onPlayEpisode: (episodeId: number, mediaFileId?: number) => void
  inEpisodesRef: React.MutableRefObject<boolean>
  onLeaveHero: () => void
}) {
  const sectionRef = useRef<HTMLDivElement>(null)
  const outerScroll = useMaoScrollArea()

  const handleSectionFocus = () => {
    onLeaveHero()
    if (!inEpisodesRef.current && sectionRef.current) {
      inEpisodesRef.current = true
      const el = sectionRef.current
      requestAnimationFrame(() => {
        outerScroll?.scrollToElement(el, { block: 'start' })
      })
    }
  }

  return (
    <div ref={sectionRef} className="flex h-screen flex-col px-8 py-8 lg:px-16">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-8 md:grid-cols-[16rem_1fr]">
        <div className="h-full min-h-0">
          <ShowSeasonsRow
            seasons={seasons}
            selectedSeason={selectedSeason}
            onSelectSeason={onSelectSeason}
            onSectionFocus={handleSectionFocus}
          />
        </div>

        <div className="h-screen min-h-0 min-w-0 -my-8">
          {isSeasonLoading ? (
            <div className="py-8 text-sm text-zinc-400">Loading episodes...</div>
          ) : (
            <ShowEpisodesGrid
              key={`episodes-${selectedSeason}`}
              episodes={episodes}
              onPlayEpisode={onPlayEpisode}
              onSectionFocus={handleSectionFocus}
            />
          )}
        </div>
      </div>
    </div>
  )
}

export function ShowPreview({
  showId
} : {
  showId :  number
}) {
  const navigate = useNavigate()
  const [selectedSeason, setSelectedSeason] = useState<number>(1)
  const [isHeroActive, setIsHeroActive] = useState(true)
  const inEpisodesRef = useRef(false)
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  const { data: show, isLoading, isError, refetch } = useGetShowById(
    { path: { id: showId ?? 0 } },
    { query: { enabled: Boolean(showId) } },
  )

  useDocumentTitle(show?.name || (showId ? `Show ${showId}` : 'Mao'))

  useEffect(() => {
    if (show?.next_up?.season_number) {
      setSelectedSeason(show.next_up.season_number)
    } else if (show?.seasons?.length) {
      const firstRegular = show.seasons.find((s) => s.season_number > 0) ?? show.seasons[0]
      if (firstRegular) setSelectedSeason(firstRegular.season_number)
    }
  }, [show?.id])

  const { data: seasonDetail, isLoading: isSeasonLoading } = useGetShowSeason(
    { path: { id: showId ?? 0, seasonNumber: selectedSeason } },
    { query: { enabled: Boolean(showId && selectedSeason >= 0) } },
  )

  useEffect(() => {
    const t1 = setTimeout(() => SpatialNavigation.updateAllLayouts(), 50)
    const t2 = setTimeout(() => SpatialNavigation.updateAllLayouts(), 300)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [showId, selectedSeason, seasonDetail?.episodes?.length])

  const addWatchlist = useAddShowToWatchlist({
    mutation: { onSuccess: () => void refetch() },
  })
  const removeWatchlist = useRemoveShowFromWatchlist({
    mutation: { onSuccess: () => void refetch() },
  })

  const sectionTiers = useMemo(() => {
    const tiers: string[][] = [['SHOW_NAV_BACK'], ['SHOW_ACTIONS'], ['SHOW_SEASONS', 'SHOW_EPISODES']]
    if (show?.cast?.length) tiers.push(['TITLE_CAST_SECTION'])
    if (show?.crew?.length) tiers.push(['TITLE_CREW_SECTION'])
    return tiers
  }, [show?.cast?.length, show?.crew?.length])

  const handleClose = () => {
    markNavigatingBack()
    if (canGoBackInApp()) {
      window.history.back()
    } else {
      void navigate({
        to: '/',
        search: (s) => s,
      })
    }
  }

  const handlePlayEpisode = (episodeId: number, mediaFileId?: number) => {
    setPlaybackMediaId(mediaFileId)
    void navigate({
      to: '/play',
      search: {
        title_id: showId ?? 0,
        episode_id: episodeId,
      },
    })
  }

  if (!showId) return null

  const firstPlayableEp =
    show?.next_up?.episode_id ??
    seasonDetail?.episodes?.find((ep) => ep.media_files.length > 0)?.id

  return (
    <OverlayContainer
      focusKey="SHOW_PREVIEW"
      focusable={false}
      backFocusKey="SHOW_NAV_BACK"
      showBackButton={isHeroActive}
      nextFocusResolver={(direction, currentFocusKey, siblings) => {
        if (direction !== 'up' && direction !== 'down') return null
        const currentTierIdx = sectionTiers.findIndex((tier) => tier.includes(currentFocusKey))
        if (currentTierIdx === -1) return null

        const step = direction === 'down' ? 1 : -1
        for (let i = currentTierIdx + step; i >= 0 && i < sectionTiers.length; i += step) {
          for (const key of sectionTiers[i]) {
            const match = siblings.find((s) => s.focusKey === key)
            if (match) return match
          }
        }
        return null
      }}
      onBackArrowPress={(direction) => {
        if (direction === 'down') {
          void setFocus(firstPlayableEp ? 'SHOW_ACTION_PLAY' : 'SHOW_ACTION_WATCHLIST')
          return false
        }
        return true
      }}
      onClose={handleClose}
      className="box-border bg-popover p-0 transition-[padding] duration-300 ease-out"
    >
      <MaoScrollArea
        id="show-preview-scroll"
        viewportRef={scrollContainerRef}
        className="mx-auto h-full w-full max-w-full bg-popover text-foreground"
        contentClassName="min-h-full"
      >
        {isLoading ? (
          <div className="flex h-screen items-center justify-center text-sm text-zinc-400">
            Loading show...
          </div>
        ) : isError || !show ? (
          <div className="flex h-screen flex-col items-center justify-center gap-3 text-sm text-zinc-400">
            <p>Failed to load show details.</p>
            <FocusingButton focusKey="SHOW_ERR_BACK" focusOnMount onClick={handleClose}>
              Back
            </FocusingButton>
          </div>
        ) : (
          <div>
            <ShowHero
              show={show}
              firstPlayableEp={firstPlayableEp}
              onPlay={handlePlayEpisode}
              watchlistPending={addWatchlist.isPending || removeWatchlist.isPending}
              onHeroFocus={() => {
                inEpisodesRef.current = false
                setIsHeroActive(true)
              }}
              onToggleWatchlist={() => {
                if (show.in_watchlist) {
                  removeWatchlist.mutate({ path: { id: show.id } })
                } else {
                  addWatchlist.mutate({ path: { id: show.id } })
                }
              }}
            />

            <ShowEpisodesSection
              seasons={show.seasons}
              selectedSeason={selectedSeason}
              onSelectSeason={setSelectedSeason}
              isSeasonLoading={isSeasonLoading}
              episodes={seasonDetail?.episodes ?? []}
              onPlayEpisode={handlePlayEpisode}
              inEpisodesRef={inEpisodesRef}
              onLeaveHero={() => setIsHeroActive(false)}
            />

            {show.cast.length > 0 && (
              <div className="pb-12" onFocus={() => { inEpisodesRef.current = false }}>
                <CastCarousel
                  cast={show.cast}
                  onArrowPress={(direction) => {
                    if (direction === 'up') {
                      if (doesFocusableExist('SHOW_EPISODES')) {
                        void setFocus('SHOW_EPISODES')
                        return false
                      }
                      if (doesFocusableExist('SHOW_SEASONS')) {
                        void setFocus('SHOW_SEASONS')
                        return false
                      }
                    }
                    return true
                  }}
                />
              </div>
            )}
            {show.crew.length > 0 && (
              <div className="pb-20" onFocus={() => { inEpisodesRef.current = false }}>
                <CrewCarousel crew={show.crew} />
              </div>
            )}
          </div>
        )}
      </MaoScrollArea>
    </OverlayContainer>
  )
}
