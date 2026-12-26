import { useState } from "react";
import { clearSavedHomeScroll } from "#lib/scroll-memory";
import { doesFocusableExist, FocusContext, setFocus, useFocusable } from "#lib/spatial-navigation";
import { useMatches, useNavigate, useRouterState, type LinkComponentProps } from "@tanstack/react-router";
import { cn } from "cn";
import { Button } from "./ui/button";
import { useHeaderContext } from "../context/header";
import { isWebOS } from "#lib/platform";
import { useAuth } from "../context/auth";
import { PawPrintIcon, Search } from "lucide-react";
import { FocusingLinkButton } from "./focus-btn";

const handleNavArrowPress = (direction: string) => {
    if (direction === 'down') {
        if (doesFocusableExist('HERO_SPOTLIGHT')) {
            void setFocus('HERO_SPOTLIGHT')
            return false
        }
        if (doesFocusableExist('SEARCH_KEY_A')) {
            void setFocus('SEARCH_KEY_A')
            return false
        }
        if (doesFocusableExist('SEARCH_INPUT')) {
            void setFocus('SEARCH_INPUT')
            return false
        }
    }
    return true
}

function HeaderNavButton({
    to,
    children,
    className,
    focusKey,
}: {
    to: LinkComponentProps['to']
    children: React.ReactNode
    className?: string
    focusKey: string
}) {
    return (
        <FocusingLinkButton
            focusKey={focusKey}
            data-role="header-button"
            // variant={focused || !!active ? 'secondary' : 'header'}
            variant={'header'}
            size="header"
            to={to as any}
            onArrowPress={handleNavArrowPress}
            onClick={() => {
                if (to === '/') {
                    clearSavedHomeScroll()
                } else if (to === '/search' && typeof window !== 'undefined') {
                    window.sessionStorage.removeItem('mao_search_focus')
                }
            }}
            activeOptions={{
                includeSearch: false
            }}
            // data-active-link={active ? String(Boolean(active)) : undefined}
            className={cn(
                className,
            )}
            focusedProps={{
                className: cn(
                    className,
                    'ring-2 ring-white bg-white! text-black!'
                )
            }}
        >
            {children}
        </FocusingLinkButton>
    )
}

function HeaderProfileButton({
    focusKey,
    className,
    onClick,
    children,
}: {
    focusKey: string
    className?: string
    onClick: () => void
    children: React.ReactNode
}) {
    const { ref, focused } = useFocusable({
        focusKey,
        onEnterPress: onClick,
        onArrowPress: handleNavArrowPress,
    })

    return (
        <Button
            ref={ref}
            type="button"
            variant={focused ? 'secondary' : 'header'}
            size="header"
            onClick={onClick}
            className={cn(
                className,
                'cursor-pointer',
                focused && 'ring-2 ring-white bg-white! text-black!'
            )}
        >
            {children}
        </Button>
    )
}

export function HeaderBar({
    isScrolled = false,
}: {
    isScrolled ?: boolean
}) {
    const navigate = useNavigate();
    const { type } = useHeaderContext()
    const pathname = useRouterState({ select: (s) => s.location.pathname })
    const searchParams = useRouterState({ select: (s) => s.location.search as Record<string, unknown> })
    const cleanPath = pathname.replace(/\/+$/, '') || '/'
    const { user, activeProfile } = useAuth()

    const showManage = !isWebOS() && Boolean(user?.is_admin)

    const preferredNavKey = cleanPath.startsWith('/search')
        ? 'NAV_SEARCH'
        : cleanPath.startsWith('/settings') && showManage
            ? 'NAV_MANAGE'
            : 'NAV_HOME'

    const matches = useMatches()
    const hasActiveRouteOverlay = matches.some(
        (m) => m.routeId.startsWith('/_home/') && m.routeId !== '/_home/'
    )

    const { ref: headerFocusRef, focusKey: headerFocusKey } = useFocusable({
        focusKey: 'NAV_HEADER',
        preferredChildFocusKey: preferredNavKey,
        saveLastFocusedChild: false,
        trackChildren: true,
        isFocusBoundary: true,
        focusBoundaryDirections: ["left", "right", "up"],
        focusable: type !== 'hidden' && !hasActiveRouteOverlay,
    })
    const [isWidthTransitioning, setIsWidthTransitioning] = useState(false)

    return (
        <FocusContext.Provider value={headerFocusKey}>
            <div
                ref={headerFocusRef}
                onTransitionStart={(e) => {
                    if (e.propertyName === 'width') setIsWidthTransitioning(true)
                }}
                onTransitionEnd={(e) => {
                    if (e.propertyName === 'width') setIsWidthTransitioning(false)
                }}
                onTransitionCancel={(e) => {
                    if (e.propertyName === 'width') setIsWidthTransitioning(false)
                }}
                className={cn(
                    "h-14 w-full flex items-center justify-stretch gap-1 *:cursor-pointer border bg-muted/80 p-1 rounded-full",
                    !isWidthTransitioning && "backdrop-blur-sm",
                    "transition-[transform,width] duration-300 shadow-xl/50 scale-100 hover:scale-100 focus-within:scale-100",
                    isScrolled && "w-14 hover:w-full contain-content",
                    hasActiveRouteOverlay && "hidden"
                )}
            >
                <Button variant={'ghost'} inert title="Mao" size={'header'} className={'aspect-square p-0'}>
                    <PawPrintIcon />
                </Button>
                <HeaderNavButton to="/" focusKey="NAV_HOME">
                    Home
                </HeaderNavButton>
                <HeaderNavButton to="/search" focusKey="NAV_SEARCH">
                    <Search className="size-4" />
                    <span>Search</span>
                </HeaderNavButton>
                {showManage && (
                    <HeaderNavButton
                        to="/settings"
                        focusKey="NAV_MANAGE"
                    >
                        <span>Manage</span>
                    </HeaderNavButton>
                )}
                {activeProfile && (
                    <HeaderProfileButton
                        focusKey="NAV_PROFILE"
                        onClick={() => {
                            navigate({ to: '/profile' })
                        }}
                        className="aspect-square p-0 gap-2 rounded-full bg-muted/80 border border-white/10"
                    >
                        <span className="flex size-full items-center justify-center rounded-full bg-muted text-foreground text-base font-bold border border-white/10">
                            {activeProfile.name ? activeProfile.name[0].toUpperCase() : 'P'}
                        </span>
                        <span className="text-sm font-medium sr-only">{activeProfile.name}</span>
                    </HeaderProfileButton>
                )}
            </div>
        </FocusContext.Provider>
    )
}