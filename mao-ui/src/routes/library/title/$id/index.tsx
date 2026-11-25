import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Button } from '#components/ui/button'
import { ChevronsDown, InfoIcon, PlayIcon, PlusIcon, RefreshCw, RotateCcw, User } from 'lucide-react'
import { cn } from 'cn'
import { ScrollArea } from '#components/ui/scroll-area'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '#components/ui/dialog'
import { useDocumentTitle } from '#hooks/use-document-title'
import { useHeaderContext } from '../../../../context/header'
import { useEffect, useRef, useState, useLayoutEffect } from 'react'
import { Field, FieldDescription, FieldGroup } from '#components/ui/field'
import { Label } from '#components/ui/label'
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '#components/ui/carousel'
import { useSyncMovieById } from '../../../../api/generated/hooks/useSyncMovieById'
import { getMovieWatchProgressQueryOptions } from '../../../../api/generated/hooks/useGetMovieWatchProgress'
import { LinkButton } from '#components/linkbutton'
import { useTitleContext } from '../../../../context/title'
import { isWebOS } from '#lib/platform'
import { useFocusable, FocusContext, setFocus } from '#lib/spatial-navigation'

export const Route = createFileRoute('/library/title/$id/')({
  component: RouteComponent,
  loader: async ({ params: { id }, context }) => {
    const id_num = parseInt(id, 10)
    const progress = await context.queryClient.ensureQueryData(
      getMovieWatchProgressQueryOptions({ path: { movieId: id_num } })
    ).catch(() => null)
    return { id: id_num, progress }
  },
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

function RouteComponent() {
  const { id, progress } = Route.useLoaderData()
  const { fromTrigger } = Route.useSearch()
  const { setType: setHeaderType } = useHeaderContext()

  const { movieInfo: { data: title_info, isLoading, isError, error, refetch } } = useTitleContext()

  const hasSavedProgress = Boolean(progress && !progress.completed && progress.position_seconds > 0)

  const navigate = useNavigate()
  const [infoOpen, setInfoOpen] = useState(false)
  const prevInfoOpenRef = useRef(false)

  // Norigin Spatial Navigation for Action Buttons
  const { ref: actionsRef, focusKey: actionsFocusKey } = useFocusable({
    focusKey: 'TITLE_ACTIONS',
    trackChildren: true,
    saveLastFocusedChild: true,
  })

  const { ref: playFocusRef, focused: playFocused } = useFocusable({
    focusKey: 'TITLE_ACTION_PLAY',
    onEnterPress: () => {
      if (Date.now() - mountTimeRef.current < 400) return
      navigate({
        to: '/library/title/$id/play',
        params: { id: title_info?.id?.toString() || String(id) },
        search: { fromTrigger, from_start: false },
      })
    },
    onFocus: () => {
      const viewport = heroRef.current?.closest('[data-slot="scroll-area-viewport"]')
      if (viewport && viewport.scrollTop > 50) {
        heroRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    },
  })

  const { ref: restartFocusRef, focused: restartFocused } = useFocusable({
    focusKey: 'TITLE_ACTION_RESTART',
    focusable: hasSavedProgress,
    onEnterPress: () => {
      if (Date.now() - mountTimeRef.current < 400) return
      navigate({
        to: '/library/title/$id/play',
        params: { id: title_info?.id?.toString() || String(id) },
        search: { fromTrigger, from_start: true },
      })
    },
    onFocus: () => {
      const viewport = heroRef.current?.closest('[data-slot="scroll-area-viewport"]')
      if (viewport && viewport.scrollTop > 50) {
        heroRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    },
  })

  const { ref: plusFocusRef, focused: plusFocused } = useFocusable({
    focusKey: 'TITLE_ACTION_PLUS',
    onEnterPress: () => {
      // Future favorite / watchlist action
    },
  })

  const { ref: syncFocusRef, focused: syncFocused } = useFocusable({
    focusKey: 'TITLE_ACTION_SYNC',
    focusable: !isWebOS(),
    onEnterPress: () => {
      handleSync()
    },
  })

  const { ref: infoFocusRef, focused: infoFocused } = useFocusable({
    focusKey: 'TITLE_ACTION_INFO',
    onEnterPress: () => {
      setInfoOpen(true)
    },
  })

  const dialogViewportRef = useRef<HTMLDivElement | null>(null)

  // Norigin Spatial Navigation for Info Dialog Content
  const { ref: dialogContentRef } = useFocusable({
    focusKey: 'TITLE_INFO_CONTENT',
    isFocusBoundary: true,
    focusable: infoOpen,
    onArrowPress: (direction) => {
      const viewport = dialogViewportRef.current
      if (viewport) {
        if (direction === 'down') {
          viewport.scrollBy({ top: 160, behavior: 'smooth' })
          return false
        }
        if (direction === 'up') {
          viewport.scrollBy({ top: -160, behavior: 'smooth' })
          return false
        }
      }
      return false
    },
  })

  // When Info dialog opens, immediately focus the dialog content
  useEffect(() => {
    if (infoOpen) {
      const timer = setTimeout(() => {
        setFocus('TITLE_INFO_CONTENT')
        dialogViewportRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [infoOpen])

  // Dedicated keyboard/remote handler while Info dialog is open
  useEffect(() => {
    if (!infoOpen) return

    const handleDialogKeyDown = (e: KeyboardEvent) => {
      const keyCode = e.keyCode

      // WebOS Back button (461) or remote Escape (27)
      if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
        e.preventDefault()
        e.stopPropagation()
        setInfoOpen(false)
        return
      }

      // Remote ArrowUp / ArrowDown scrolling
      const viewport = dialogViewportRef.current
      if (viewport) {
        if (keyCode === 40 || e.key === 'ArrowDown' || e.key === 'Down') {
          e.preventDefault()
          viewport.scrollBy({ top: 160, behavior: 'smooth' })
        } else if (keyCode === 38 || e.key === 'ArrowUp' || e.key === 'Up') {
          e.preventDefault()
          viewport.scrollBy({ top: -160, behavior: 'smooth' })
        }
      }
    }

    window.addEventListener('keydown', handleDialogKeyDown, true)
    return () => window.removeEventListener('keydown', handleDialogKeyDown, true)
  }, [infoOpen])

  // Restore focus to Info button when Info dialog closes
  useEffect(() => {
    if (prevInfoOpenRef.current && !infoOpen) {
      setFocus('TITLE_ACTION_INFO')
    }
    prevInfoOpenRef.current = infoOpen
  }, [infoOpen])

  // Listen for mao:close-dialog event (e.g. Back button pressed while dialog open)
  useEffect(() => {
    const handleClose = () => {
      if (infoOpen) {
        setInfoOpen(false)
      }
    }
    window.addEventListener('mao:close-dialog', handleClose)
    return () => window.removeEventListener('mao:close-dialog', handleClose)
  }, [infoOpen])

  // Use Kubb auto-generated TanStack Query hook

  // Use Kubb auto-generated mutation hook for explicit sync
  const syncMutation = useSyncMovieById({
    mutation: {
      onSuccess: () => {
        refetch()
      },
    },
  })

  useDocumentTitle(title_info?.title || `Title ${id}`)

  const playButtonRef = useRef<HTMLButtonElement | null>(null)
  const heroRef = useRef<HTMLDivElement | null>(null)
  const mountTimeRef = useRef(Date.now())

  const [isReady, setIsReady] = useState(false)

  // Ensure title page always starts cleanly at the top of the viewport
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    const viewport = heroRef.current?.closest('[data-slot="scroll-area-viewport"]') || document.querySelector('[data-slot="scroll-area-viewport"]')
    if (viewport) {
      viewport.scrollTop = 0
    }
  }, [id])

  useEffect(() => {
    // Wait for the 0.75s backdrop layout transition to complete before rendering and fading in title info
    const timer = setTimeout(() => {
      setIsReady(true)
    }, 800)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (isReady) {
      // Delay focus until fade-in finishes and DOM layout has fully settled
      const timer = setTimeout(() => {
        setFocus('TITLE_ACTION_PLAY')
        playButtonRef.current?.focus({ preventScroll: true })
      }, 400)
      return () => clearTimeout(timer)
    }
  }, [isReady])

  useEffect(() => {
    setHeaderType(isWebOS() ? 'hidden' : 'floating')
    return () => {
      setHeaderType()
    }
  }, [])

  const handleSync = () => {
    syncMutation.mutate({ path: { id } })
  }

  if (isLoading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-zinc-950 text-white">
        <div className="flex items-center gap-3 text-zinc-400">
          <RefreshCw className="h-6 w-6 animate-spin text-amber-400" />
          <span>Loading local media details...</span>
        </div>
      </div>
    )
  }

  // Not synced locally (or 404 from local SQLite database)
  if (isError || !title_info) {
    const errorMsg = (error as any)?.data?.error || (error as any)?.message
    const errorDetails = (error as any)?.data?.details
    const mutationError = (syncMutation.error as any)?.data?.error || syncMutation.error?.message

    return (
      <div className="flex h-screen w-screen items-center justify-center bg-zinc-950 px-4 text-white">
        <div className="flex max-w-md flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/80 p-8 text-center shadow-2xl backdrop-blur-md">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-zinc-800 text-zinc-400">
            <RefreshCw className={cn('h-8 w-8', syncMutation.isPending && 'animate-spin text-amber-400')} />
          </div>
          <h1 className="mt-5 text-2xl font-bold tracking-tight">Movie Not Synced Locally</h1>
          <p className="mt-2 text-sm text-zinc-400">
            Movie ID <span className="font-mono text-zinc-200">#{id}</span> is not cached in SQLite yet. Syncing will download the metadata, cast images, and media assets to the local filesystem for fast access.
          </p>
          {errorMsg && <p className="mt-2 text-xs text-amber-400/80">{errorMsg}</p>}
          {errorDetails && <p className="mt-1 text-xs text-zinc-500">{errorDetails}</p>}
          {mutationError && <p className="mt-3 text-xs text-rose-400">{mutationError}</p>}
          <Button
            size="lg"
            className="mt-6 w-full cursor-pointer font-medium"
            disabled={syncMutation.isPending}
            onClick={handleSync}
          >
            {syncMutation.isPending ? (
              <>
                <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                Syncing TMDB & Assets...
              </>
            ) : (
              'Sync from TMDB'
            )}
          </Button>
        </div>
      </div>
    )
  }

  const directors = (title_info.crew || []).filter((c) => c.job.toLowerCase() === 'director')
  const logoUrl = title_info.images.logo_url

  return (
    <div className="relative h-screen w-screen">
      <div className="fixed top-0 left-0 -z-1 h-screen w-screen bg-linear-to-r from-black/75 to-75% to-transparent" />
      <div className="relative grid h-screen grid-cols-1 bg-black/25">
        <ScrollArea
          className="h-screen min-h-0 w-full overflow-x-hidden"
          viewportClassName="snap-y snap-mandatory scroll-smooth"
        >
          <div
            className={cn(
              "flex min-h-screen w-full flex-col items-stretch justify-center overflow-x-hidden *:px-30",
              "transition-opacity duration-500 ease-out",
              isReady ? "opacity-100" : "opacity-0 pointer-events-none"
            )}
          >
            {/* Hero Section */}
            <div
              ref={heroRef}
              id="title-hero"
              data-hero="true"
              className={cn(
                'grid h-screen grid-cols-1 grid-rows-[1fr_auto_auto] gap-10 py-16 snap-start snap-always',
                'bg-linear-to-t from-black/75 to-75% to-transparent',
              )}
            >
              <div className="row-start-2 row-end-3">
                {logoUrl ? (
                  <img
                    alt={title_info.title}
                    className="max-h-32 max-w-sm drop-shadow-lg/50"
                    src={logoUrl}
                  />
                ) : (
                  <h1 className="max-w-1/2 text-5xl font-semibold">
                    {title_info.title}
                  </h1>
                )}
              </div>
              <div className="row-start-3 space-y-5">
                <div className="flex items-center justify-start gap-2 text-foreground">
                  {title_info.certification && (
                    <>
                      <span className="text-sm px-2 py-px bg-muted border border-foreground text-foreground rounded-sm font-semibold">
                        {title_info.certification}
                      </span>
                      {" • "}
                    </>
                  )}
                  {title_info.release_date && (
                    <span>{title_info.release_date.split('-')[0]} • </span>
                  )}
                  {title_info.runtime ? `${title_info.runtime} mins • ` : ''}
                  <span>
                    {(title_info.genres || [])
                      .slice(0, Math.min(2, title_info.genres.length))
                      .map((g) => g.name)
                      .join(' • ')}
                  </span>
                </div>
                {
                  title_info.tags && title_info.tags.length > 0 &&
                  <div className="flex items-center justify-start gap-2">
                    {
                      title_info.tags.map((t) => {
                        return (
                          <span className="bg-foreground text-muted rounded-sm px-2 font-semibold">
                            {t}
                          </span>)
                      })
                    }
                  </div>
                }
                <div className="grid grid-cols-[62.5%_1fr_auto]">
                  <div className="flex flex-col items-start justify-center gap-5">
                    {title_info.tagline && (
                      <p className="max-w-full leading-8 italic text-foreground">
                        {title_info.tagline}
                      </p>
                    )}
                    <p className="line-clamp-3 max-w-full leading-8 text-foreground">
                      {title_info.overview}
                    </p>
                  </div>
                  <div className="col-start-3 flex flex-col gap-2 self-end">
                    {directors.length > 0 && (
                      <div>
                        <span className="opacity-50">Directed by </span>
                        {directors
                          .slice(0, Math.min(3, directors.length))
                          .map((d) => d.name)
                          .join(' • ')}
                      </div>
                    )}
                    {(title_info.cast || []).length > 0 && (
                      <div>
                        <span className="opacity-50">Starring </span>
                        {title_info.cast
                          .slice(0, Math.min(3, title_info.cast.length))
                          .map((d) => d.name)
                          .join(', ')}
                      </div>
                    )}
                  </div>
                </div>
                <FocusContext.Provider value={actionsFocusKey}>
                  <div
                    ref={actionsRef}
                    className="flex items-center justify-start gap-4 *:cursor-pointer [&>button]:focus:scale-105 [&>button]:hover:scale-105"
                  >
                    <LinkButton
                      ref={(el: HTMLButtonElement | null) => {
                        playFocusRef.current = el
                        playButtonRef.current = el
                      }}
                      className={cn('text-lg', playFocused && 'ring-2 ring-white scale-105')}
                      size={'lg'}
                      to='/library/title/$id/play'
                      params={{ id: title_info.id.toString() }}
                      search={{ fromTrigger: fromTrigger, from_start: false }}
                      onClick={(e) => {
                        // Prevent click event propagation from home screen "More Info" button
                        if (Date.now() - mountTimeRef.current < 400) {
                          e.preventDefault()
                          e.stopPropagation()
                        }
                      }}
                      onFocus={() => {
                        const viewport = heroRef.current?.closest('[data-slot="scroll-area-viewport"]')
                        if (viewport && viewport.scrollTop > 50) {
                          heroRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                        }
                      }}
                    >
                      <PlayIcon className='fill-current' /> {hasSavedProgress ? 'Continue Watching' : 'Play'}
                    </LinkButton>
                    {hasSavedProgress && (
                      <LinkButton
                        ref={(el: HTMLButtonElement | null) => {
                          restartFocusRef.current = el
                        }}
                        className={cn('text-lg', restartFocused && 'ring-2 ring-white scale-105')}
                        size={'lg'}
                        variant={'outline'}
                        to='/library/title/$id/play'
                        params={{ id: title_info.id.toString() }}
                        search={{ fromTrigger: fromTrigger, from_start: true }}
                        onClick={(e) => {
                          if (Date.now() - mountTimeRef.current < 400) {
                            e.preventDefault()
                            e.stopPropagation()
                          }
                        }}
                        onFocus={() => {
                          const viewport = heroRef.current?.closest('[data-slot="scroll-area-viewport"]')
                          if (viewport && viewport.scrollTop > 50) {
                            heroRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }
                        }}
                      >
                        <RotateCcw className="h-5 w-5" /> Watch from Beginning
                      </LinkButton>
                    )}
                    <Button
                      ref={plusFocusRef}
                      size={'icon-lg'}
                      variant={'outline'}
                      className={cn(plusFocused && 'ring-2 ring-white scale-105 bg-muted text-foreground')}
                    >
                      <PlusIcon />
                    </Button>
                    {
                      !isWebOS() &&
                      <Button
                        ref={syncFocusRef}
                        size={'icon-lg'}
                        variant={'outline'}
                        title="Re-sync metadata and images from TMDB"
                        disabled={syncMutation.isPending}
                        onClick={handleSync}
                        className={cn(syncFocused && 'ring-2 ring-white scale-105 bg-muted text-foreground')}
                      >
                        <RefreshCw className={cn(syncMutation.isPending && 'animate-spin text-amber-400')} />
                      </Button>
                    }
                    <Dialog open={infoOpen} onOpenChange={setInfoOpen}>
                      <DialogTrigger
                        render={
                          <Button
                            ref={infoFocusRef}
                            size={'icon-lg'}
                            variant={'outline'}
                            onClick={() => setInfoOpen(true)}
                            className={cn(infoFocused && 'ring-2 ring-white scale-105 bg-muted text-foreground')}
                          >
                            <InfoIcon />
                          </Button>
                        }
                      />
                      <DialogContent showCloseButton={false} className={'grid-rows-[auto_1fr] h-[85vh] w-full min-w-[50vw] bg-muted'}>
                        <DialogHeader className="shrink min-h-0 p-6">
                          <DialogTitle className={'text-2xl font-bold'}>
                            {title_info.title}
                          </DialogTitle>
                          <DialogDescription>
                            {(title_info.genres || []).map((g) => g.name).join(' • ')}
                          </DialogDescription>
                        </DialogHeader>
                        <div
                          ref={dialogContentRef}
                          tabIndex={-1}
                          className="h-full flex-1 min-h-0 overflow-hidden px-6 pb-6 outline-none"
                        >
                          <ScrollArea viewportRef={dialogViewportRef} className="h-full flex-1 overflow-y-auto pr-1 text-base">
                            <p>{title_info.overview}</p>
                            {title_info.release_date && (
                              <div className="mt-2 flex items-center gap-1 text-muted-foreground">
                                {new Date(title_info.release_date).toLocaleDateString('en-US', {
                                  month: 'short',
                                  day: '2-digit',
                                  year: 'numeric',
                                })}
                              </div>
                            )}
                            <div className="mt-4">
                              <b className="text-lg scale-105">Information</b>
                              <FieldGroup className="mt-3">
                                <Field>
                                  <Label className="text-base">Release Date</Label>
                                  <FieldDescription className="text-base">
                                    {title_info.release_date
                                      ? new Date(title_info.release_date).toLocaleDateString('en-US', {
                                        month: 'short',
                                        day: '2-digit',
                                        year: 'numeric',
                                      })
                                      : 'N/A'}
                                  </FieldDescription>
                                </Field>
                                <Field>
                                  <Label className="text-base">Runtime</Label>
                                  <FieldDescription className="text-base">
                                    {title_info.runtime} mins
                                  </FieldDescription>
                                </Field>
                              </FieldGroup>
                            </div>

                            {/* Cast subsection in Information dialog */}
                            {(title_info.cast || []).length > 0 && (
                              <div className="mt-6">
                                <b className="text-lg">Cast Members</b>
                                <div className="mt-3 grid grid-cols-2 gap-2.5 overflow-y-auto pr-1">
                                  {title_info.cast.slice(0, 16).map((c) => (
                                    <div
                                      key={c.id}
                                      className="flex items-center gap-2.5 rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-4"
                                    >
                                      {c.profile_url ? (
                                        <img
                                          src={c.profile_url}
                                          alt={c.name}
                                          className="h-14 w-14 shrink-0 rounded-full object-cover"
                                          loading="lazy"
                                        />
                                      ) : (
                                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-500">
                                          <User className="h-8 w-8" />
                                        </div>
                                      )}
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-semibold text-zinc-200">
                                          {c.name}
                                        </p>
                                        <p className="truncate text-sm text-zinc-400">{c.character}</p>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </ScrollArea>
                        </div>
                      </DialogContent>
                    </Dialog>
                  </div>
                </FocusContext.Provider>
                <div className='text-sm w-full flex gap-1 items-center justify-center text-muted-foreground tracking-wider opacity-75 font-semibold'>
                  <ChevronsDown /> More
                </div>
              </div>
            </div>

            {/* Bottom Section: Top Cast & Details (deferred until transition completes) */}
            {isReady && (
              <div className="bg-black/75 pb-20 pt-6 snap-start animate-in fade-in duration-500">
                {/* Cast Carousel */}
                {(title_info.cast || []).length > 0 && (
                  <div className="mb-12">
                    <div className="mb-6 flex items-center justify-between">
                      <div>
                        <h2 className="text-2xl font-bold tracking-tight text-white">Cast</h2>
                      </div>
                    </div>

                    <div className="relative">
                      <Carousel opts={{ align: 'start', dragFree: true }} className="w-full">
                        <CarouselContent className="ml-4 py-3">
                          {title_info.cast.slice(0, 24).map((member) => (
                            <CarouselItem
                              key={member.id}
                              className="basis-36 pl-4 sm:basis-40 md:basis-44"
                            >
                              <div className="group flex flex-col" tabIndex={0}>
                                <div className="relative aspect-2/3 w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 shadow-md transition-all duration-300 group-hover:scale-105 group-hover:border-zinc-700">
                                  {member.profile_url ? (
                                    <img
                                      src={member.profile_url}
                                      alt={member.name}
                                      className="h-full w-full object-cover transition-opacity duration-300"
                                      loading="lazy"
                                    />
                                  ) : (
                                    <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 text-zinc-600">
                                      <User className="h-10 w-10 stroke-1 text-zinc-500" />
                                      <span className="mt-2 px-2 text-center text-xs text-zinc-500">
                                        No Photo
                                      </span>
                                    </div>
                                  )}
                                </div>
                                <div className="mt-2.5 px-0.5">
                                  <p className="truncate text-sm font-medium text-zinc-100 transition-colors group-hover:text-amber-400">
                                    {member.name}
                                  </p>
                                  <p className="truncate text-xs text-zinc-400">
                                    {member.character}
                                  </p>
                                </div>
                              </div>
                            </CarouselItem>
                          ))}
                        </CarouselContent>
                        <CarouselPrevious className="-left-5 hidden border-zinc-700 bg-zinc-900/90 text-white hover:bg-zinc-800 md:flex" />
                        <CarouselNext className="-right-5 hidden border-zinc-700 bg-zinc-900/90 text-white hover:bg-zinc-800 md:flex" />
                      </Carousel>
                    </div>
                  </div>
                )}

                {/* Media Sources & MediaInfo Badges */}
                {(title_info.media_files || []).length > 0 && (
                  <div className="mb-12">
                    <div className="mb-4 flex items-center justify-between">
                      <div>
                        <h2 className="text-2xl font-bold tracking-tight text-white">Media Sources</h2>
                        <p className="mt-1 text-xs text-zinc-400">
                          {(title_info.media_files || []).length} physical file{(title_info.media_files || []).length > 1 ? 's' : ''} mapped to this movie
                        </p>
                      </div>
                    </div>

                    <div className="space-y-3">
                      {(title_info.media_files || []).map((file) => (
                        <div
                          key={file.id}
                          tabIndex={0}
                          className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-4 transition-colors hover:border-zinc-700"
                        >
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-zinc-200 text-sm">
                                {file.file_name}
                              </p>
                              <p className="truncate font-mono text-xs text-zinc-500 mt-0.5">
                                {file.file_path}
                              </p>
                            </div>
                            <span className="shrink-0 font-mono text-xs text-zinc-400">
                              {formatBytes(file.file_size)}
                            </span>
                          </div>

                          {/* Stream Badges */}
                          <div className="mt-3 flex flex-wrap items-center gap-1.5">
                            {file.resolution_label && (
                              <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-300">
                                {file.resolution_label}
                              </span>
                            )}
                            {file.resolution && (
                              <span className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-xs font-mono text-zinc-300">
                                {file.resolution}
                              </span>
                            )}
                            {(file.video_codec || []).map((vt) => (
                              <span key={vt.id} className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-xs font-mono text-zinc-300">
                                {vt.codec}
                                {vt.bitrate ? ` • ${(vt.bitrate / 1000000).toFixed(1)} Mbps` : ''}
                              </span>
                            ))}
                            {file.hdr_format && file.hdr_format !== 'SDR' && (
                              <span className="rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 text-xs font-medium text-purple-300">
                                {file.hdr_format}
                              </span>
                            )}
                            {(file.audio_codec || []).map((at) => (
                              <span key={at.id} className="rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-300">
                                {at.codec} {at.channels ? `(${at.channels})` : ''}
                                {at.bitrate ? ` • ${(at.bitrate / 1000).toFixed(0)} kbps` : ''}
                              </span>
                            ))}
                            {file.duration_seconds ? (
                              <span className="rounded-md border border-zinc-700/60 bg-zinc-800/60 px-2 py-0.5 text-xs text-zinc-400">
                                {formatDuration(file.duration_seconds)}
                              </span>
                            ) : null}
                            <span className="rounded-md border border-zinc-700/60 bg-zinc-800/60 px-2 py-0.5 text-xs uppercase text-zinc-400">
                              {file.extension}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Raw JSON Debug/Inspector */}
                <details className="rounded-xl border border-zinc-800/60 bg-zinc-950/60 p-4">
                  <summary className="cursor-pointer text-xs font-mono text-zinc-500 hover:text-zinc-300">
                    Raw Movie Metadata (Click to expand)
                  </summary>
                  <pre className="mt-3 max-h-96 overflow-auto text-xs text-zinc-400">
                    {JSON.stringify(title_info, null, 2)}
                  </pre>
                </details>
              </div>
            )}
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}
