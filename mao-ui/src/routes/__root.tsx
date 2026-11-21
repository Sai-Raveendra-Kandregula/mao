import { createRootRoute, Link, Outlet } from '@tanstack/react-router'
// import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'
import { PawPrintIcon } from 'lucide-react'
import { useEffect } from 'react'
import { useHeaderContext } from '../context/header'
import { cn } from 'cn'
import { LinkButton } from '#components/linkbutton'
import { useGetUnmatchedMedia } from '../api/generated/hooks/useGetUnmatchedMedia'
import { initPlatform, useIsWebOS } from '../lib/platform'
import { initSpatialNavigation } from '../lib/spatial-navigation'

const RootLayout = () => {
  const { type } = useHeaderContext();
  const isWebOS = useIsWebOS();
  const { data: unmatchedData } = useGetUnmatchedMedia({
    query: { limit: 1 },
  })
  const totalUnmatched = unmatchedData?.total || 0

  useEffect(() => {
    initPlatform()
    const cleanup = initSpatialNavigation()
    return cleanup
  }, [])

  return <>
    <header className={cn(
      'grid grid-cols-[1fr_auto_1fr] gap-3',
      "sticky",
      type === "floating" && "fixed",
      type === "hidden" && "hidden",
      'top-0 h-24 px-6 w-full bg-linear-to-b from-black/50 to-transparent z-100',
    )}>
      <div className='h-full pl-6 flex items-center gap-3'>
        <Link to='/' title='Mao' className="flex items-center gap-2" disabled={isWebOS}>
          <PawPrintIcon />
        </Link>
        {/* {isWebOS && (
          <span className="text-[11px] font-semibold tracking-wider uppercase px-2 py-0.5 rounded-full bg-red-600/20 text-red-400 border border-red-500/30">
            webOS TV
          </span>
        )} */}
      </div>
      <div className='h-full pl-6 flex items-center gap-2.5 *:cursor-pointer bg-transparent transition-transform scale-90 hover:scale-100 focus-within:scale-100'>
        <LinkButton variant={'header'} size={'header'} to='/'
          activeProps={{
            variant: "secondary",
          }}>Home</LinkButton>
        <LinkButton variant={'header'} size={'header'} to='/search' activeProps={{
          variant: "secondary"
        }}>Search</LinkButton>
        <LinkButton variant={'header'} size={'header'} to='/library' activeProps={{
          variant: "secondary"
        }}>Library</LinkButton>
        <LinkButton variant={'header'} size={'header'} to='/settings' activeProps={{
          variant: "secondary"
        }} className="relative inline-flex items-center gap-1.5">
          <span>Manage</span>
          {totalUnmatched > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-zinc-950">
              {totalUnmatched}
            </span>
          )}
        </LinkButton>
      </div>
    </header>
    <div
      className={cn(
        'fixed h-screen w-screen top-0',
        'bg-linear-to-b from-violet-800/20 to-transparent -z-2'
      )}
    />
    <Outlet />
    {/* <TanStackRouterDevtools /> */}
  </>
}

export const Route = createRootRoute({ component: RootLayout })