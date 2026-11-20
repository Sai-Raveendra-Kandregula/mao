import { createRootRoute, Link, Outlet } from '@tanstack/react-router'
// import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'
import { PawPrintIcon } from 'lucide-react'
import { useHeaderContext } from '../context/header'
import { cn } from 'cn'

const RootLayout = () => {
  const { type } = useHeaderContext();
  return <>
    <header className={cn(
      "sticky",
      type === "floating" && "fixed",
      'top-0 h-24 px-6 w-full bg-linear-to-b from-black/50 to-transparent z-100'
      )}>
    <div className='h-full pl-6 flex items-center'>
      <Link to='/' title='Mao'>
        <PawPrintIcon />
      </Link>
    </div>
    </header>
    <Outlet />
    {/* <TanStackRouterDevtools /> */}
  </>
}

export const Route = createRootRoute({ component: RootLayout })