import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, CheckCircle2, Delete, Loader2, LogOut, Server, Users } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '#components/ui/dialog'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { isWebOS } from '#lib/platform'
import { cn } from 'cn'

const RECENT_SERVERS_KEY = 'mao_recent_servers'

const TV_SERVER_KEYS: string[][] = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ':'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm', '.', '/', '-'],
]

function normalizeServerUrl(input: string): string {
    let url = input.trim()
    if (!url) return ''
    if (!/^https?:\/\//i.test(url)) {
        url = `http://${url}`
    }
    return url.replace(/\/+$/, '')
}

function loadRecentServers(currentOrigin: string): string[] {
    try {
        const raw = window.localStorage.getItem(RECENT_SERVERS_KEY)
        const parsed = raw ? (JSON.parse(raw) as unknown) : []
        const list = Array.isArray(parsed)
            ? parsed.filter((item): item is string => typeof item === 'string' && item.length > 0)
            : []
        if (currentOrigin && !list.includes(currentOrigin)) {
            return [currentOrigin, ...list].slice(0, 6)
        }
        return list.slice(0, 6)
    } catch {
        return currentOrigin ? [currentOrigin] : []
    }
}

function saveRecentServer(url: string) {
    try {
        const current = loadRecentServers(window.location.origin)
        const next = [url, ...current.filter((u) => u !== url)].slice(0, 6)
        window.localStorage.setItem(RECENT_SERVERS_KEY, JSON.stringify(next))
    } catch {
        // Ignore storage errors
    }
}

async function testServerReachable(url: string, timeoutMs = 4000): Promise<boolean> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
        const res = await fetch(`${url}/api/auth/status`, {
            method: 'GET',
            mode: 'cors',
            signal: controller.signal,
        })
        clearTimeout(timer)
        return res.status > 0
    } catch {
        clearTimeout(timer)
        return false
    }
}

export interface ProfileMenuDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    profileName?: string
    onSwitchProfile: () => void
    onSignOut: () => void
}

export function ProfileMenuDialog({
    open,
    onOpenChange,
    profileName,
    onSwitchProfile,
    onSignOut,
}: ProfileMenuDialogProps) {
    const isTV = isWebOS()
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''
    const [view, setView] = useState<'menu' | 'server'>('menu')
    const [serverInput, setServerInput] = useState(currentOrigin)
    const [recentServers, setRecentServers] = useState<string[]>(() => loadRecentServers(currentOrigin))
    const [status, setStatus] = useState<{ type: 'error' | 'info'; text: string } | null>(null)
    const [isConnecting, setIsConnecting] = useState(false)
    const [focusedKey, setFocusedKey] = useState('PROFILE_MENU_SWITCH_PROFILE')

    const inputRef = useRef<HTMLInputElement | null>(null)
    const buttonRefs = useRef<Map<string, HTMLButtonElement>>(new Map())

    const setButtonRef = useCallback((key: string) => (el: HTMLButtonElement | null) => {
        if (el) {
            buttonRefs.current.set(key, el)
        } else {
            buttonRefs.current.delete(key)
        }
    }, [])

    const focusItem = useCallback((key: string) => {
        setFocusedKey(key)
        buttonRefs.current.get(key)?.focus({ preventScroll: true })
    }, [])

    // 2D navigation grid for deterministic D-pad / keyboard navigation inside the dialog
    const navRows = useMemo(() => {
        if (view === 'menu') {
            return isTV
                ? [
                      ['PROFILE_MENU_SWITCH_PROFILE'],
                      ['PROFILE_MENU_SIGN_OUT'],
                      ['PROFILE_MENU_SWITCH_SERVER'],
                  ]
                : [['PROFILE_MENU_SWITCH_PROFILE'], ['PROFILE_MENU_SIGN_OUT']]
        }
        const rows: string[][] = [['SERVER_BACK_BTN', 'SERVER_CONNECT_BTN']]
        for (let i = 0; i < recentServers.length; i++) {
            rows.push([`SERVER_RECENT_${i}`])
        }
        if (isTV) {
            for (const row of TV_SERVER_KEYS) {
                rows.push(row.map((ch) => `SERVER_KEY_${ch}`))
            }
            rows.push(['SERVER_KEY_HTTP', 'SERVER_KEY_CLEAR', 'SERVER_KEY_BACKSPACE'])
        }
        return rows
    }, [view, recentServers.length, isTV])

    useEffect(() => {
        if (!open) return
        setView('menu')
        setServerInput(currentOrigin)
        setRecentServers(loadRecentServers(currentOrigin))
        setStatus(null)
        setIsConnecting(false)
        const timer = setTimeout(() => {
            focusItem('PROFILE_MENU_SWITCH_PROFILE')
        }, 50)
        return () => clearTimeout(timer)
    }, [open, currentOrigin, focusItem])

    useEffect(() => {
        if (!open) return
        const initialKey =
            view === 'menu'
                ? 'PROFILE_MENU_SWITCH_PROFILE'
                : isTV
                  ? 'SERVER_KEY_1'
                  : 'SERVER_CONNECT_BTN'
        const timer = setTimeout(() => {
            focusItem(initialKey)
        }, 50)
        return () => clearTimeout(timer)
    }, [open, view, isTV, focusItem])

    const handleConnect = useCallback(async (rawUrl: string) => {
        const normalized = normalizeServerUrl(rawUrl)
        if (!normalized) {
            setStatus({ type: 'error', text: 'Please enter a server address.' })
            return
        }

        setIsConnecting(true)
        setStatus({ type: 'info', text: `Connecting to ${normalized}...` })

        const reachable = await testServerReachable(normalized)
        if (!reachable) {
            setIsConnecting(false)
            setStatus({
                type: 'error',
                text: `Could not reach Mao server at ${normalized}. Check the address and port.`,
            })
            return
        }

        saveRecentServer(normalized)
        const targetUrl = isTV ? `${normalized}/?webos=1` : `${normalized}/`
        window.location.replace(targetUrl)
    }, [isTV])

    useEffect(() => {
        if (!open) return
        const handleClose = () => {
            if (view === 'server') {
                setView('menu')
                setStatus(null)
            } else {
                onOpenChange(false)
            }
        }
        window.addEventListener('mao:close-dialog', handleClose)
        return () => window.removeEventListener('mao:close-dialog', handleClose)
    }, [open, view, onOpenChange])

    useEffect(() => {
        if (!open) return

        const findPos = (key: string): [number, number] => {
            for (let r = 0; r < navRows.length; r++) {
                const c = navRows[r].indexOf(key)
                if (c !== -1) return [r, c]
            }
            return [0, 0]
        }

        const handleKeyDown = (e: KeyboardEvent) => {
            const keyCode = e.keyCode

            if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
                e.preventDefault()
                e.stopPropagation()
                e.stopImmediatePropagation()
                if (view === 'server') {
                    setView('menu')
                    setStatus(null)
                } else {
                    onOpenChange(false)
                }
                return
            }

            // On non-TV desktop, allow typing & Left/Right cursor inside the server input
            if (!isTV && document.activeElement === inputRef.current) {
                if (e.key === 'Enter' || keyCode === 13) {
                    e.preventDefault()
                    e.stopPropagation()
                    void handleConnect(serverInput)
                    return
                }
                if (keyCode === 40 || e.key === 'ArrowDown') {
                    e.preventDefault()
                    e.stopPropagation()
                    e.stopImmediatePropagation()
                    focusItem(recentServers.length > 0 ? 'SERVER_RECENT_0' : 'SERVER_CONNECT_BTN')
                    return
                }
                if (keyCode === 38 || e.key === 'ArrowUp') {
                    e.preventDefault()
                    e.stopPropagation()
                    e.stopImmediatePropagation()
                    focusItem('SERVER_BACK_BTN')
                    return
                }
                return
            }

            const isUp = keyCode === 38 || e.key === 'ArrowUp' || e.key === 'Up'
            const isDown = keyCode === 40 || e.key === 'ArrowDown' || e.key === 'Down'
            const isLeft = keyCode === 37 || e.key === 'ArrowLeft' || e.key === 'Left'
            const isRight = keyCode === 39 || e.key === 'ArrowRight' || e.key === 'Right'
            const isEnter = keyCode === 13 || keyCode === 28 || e.key === 'Enter'

            if (!isUp && !isDown && !isLeft && !isRight && !isEnter) return

            e.preventDefault()
            e.stopPropagation()
            e.stopImmediatePropagation()

            if (isEnter) {
                buttonRefs.current.get(focusedKey)?.click()
                return
            }

            const [r, c] = findPos(focusedKey)
            const currentRow = navRows[r] || []

            if (isLeft) {
                if (c > 0) {
                    focusItem(currentRow[c - 1])
                }
                return
            }

            if (isRight) {
                if (c < currentRow.length - 1) {
                    focusItem(currentRow[c + 1])
                }
                return
            }

            if (isUp && r > 0) {
                const targetRow = navRows[r - 1]
                const ratio = currentRow.length > 1 ? c / (currentRow.length - 1) : 0
                const targetCol = Math.min(
                    targetRow.length - 1,
                    Math.round(ratio * (targetRow.length - 1))
                )
                focusItem(targetRow[targetCol])
                return
            }

            if (isDown && r < navRows.length - 1) {
                const targetRow = navRows[r + 1]
                const ratio = currentRow.length > 1 ? c / (currentRow.length - 1) : 0
                const targetCol = Math.min(
                    targetRow.length - 1,
                    Math.round(ratio * (targetRow.length - 1))
                )
                focusItem(targetRow[targetCol])
            }
        }

        window.addEventListener('keydown', handleKeyDown, true)
        return () => window.removeEventListener('keydown', handleKeyDown, true)
    }, [open, view, navRows, focusedKey, focusItem, isTV, serverInput, recentServers.length, handleConnect, onOpenChange])

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className={cn(
                    'bg-zinc-900 border-zinc-800 text-white',
                    view === 'server' ? 'w-[min(42rem,calc(100%-2rem))] sm:max-w-[42rem]' : 'w-[min(26rem,calc(100%-2rem))] sm:max-w-[26rem]'
                )}
            >
                <div className="space-y-4">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2.5">
                            {view === 'server' && (
                                <Button
                                    ref={setButtonRef('SERVER_BACK_BTN')}
                                    type="button"
                                    variant="ghost"
                                    onClick={() => {
                                        setView('menu')
                                        setStatus(null)
                                    }}
                                    className={cn(
                                        'h-8 w-8 p-0 rounded-full cursor-pointer transition-all',
                                        focusedKey === 'SERVER_BACK_BTN' && 'ring-2 ring-white bg-white/20 text-white'
                                    )}
                                >
                                    <ArrowLeft className="size-4" />
                                </Button>
                            )}
                            <span>{view === 'menu' ? (profileName || 'Account') : 'Switch Server'}</span>
                        </DialogTitle>
                    </DialogHeader>

                    {view === 'menu' ? (
                        <div className="flex flex-col gap-2.5 pt-1">
                            <div className="rounded-lg border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs text-zinc-400">
                                Connected to <span className="font-mono text-zinc-200">{currentOrigin}</span>
                            </div>

                            <Button
                                ref={setButtonRef('PROFILE_MENU_SWITCH_PROFILE')}
                                type="button"
                                variant="ghost"
                                onClick={() => {
                                    onOpenChange(false)
                                    onSwitchProfile()
                                }}
                                className={cn(
                                    'h-12 justify-start gap-3 px-4 text-base bg-white/5 hover:bg-white/15 cursor-pointer transition-all',
                                    focusedKey === 'PROFILE_MENU_SWITCH_PROFILE' && 'ring-2 ring-white bg-white/20 text-white scale-[1.02]'
                                )}
                            >
                                <Users className="size-5 text-zinc-300" />
                                <span>Switch Profile</span>
                            </Button>

                            <Button
                                ref={setButtonRef('PROFILE_MENU_SIGN_OUT')}
                                type="button"
                                variant="ghost"
                                onClick={() => {
                                    onOpenChange(false)
                                    onSignOut()
                                }}
                                className={cn(
                                    'h-12 justify-start gap-3 px-4 text-base bg-white/5 hover:bg-rose-500/20 text-rose-300 hover:text-rose-200 cursor-pointer transition-all',
                                    focusedKey === 'PROFILE_MENU_SIGN_OUT' && 'ring-2 ring-white bg-rose-500/30 text-white scale-[1.02]'
                                )}
                            >
                                <LogOut className="size-5" />
                                <span>Sign Out</span>
                            </Button>

                            {isTV && (
                                <Button
                                    ref={setButtonRef('PROFILE_MENU_SWITCH_SERVER')}
                                    type="button"
                                    variant="ghost"
                                    onClick={() => {
                                        setView('server')
                                        setStatus(null)
                                    }}
                                    className={cn(
                                        'h-12 justify-start gap-3 px-4 text-base bg-white/5 hover:bg-white/15 cursor-pointer transition-all',
                                        focusedKey === 'PROFILE_MENU_SWITCH_SERVER' && 'ring-2 ring-white bg-white/20 text-white scale-[1.02]'
                                    )}
                                >
                                    <Server className="size-5 text-zinc-300" />
                                    <span>Switch Server</span>
                                </Button>
                            )}
                        </div>
                    ) : (
                        <div className="space-y-4 pt-1">
                            <div className="flex gap-2">
                                <Input
                                    ref={inputRef}
                                    value={serverInput}
                                    onChange={(e) => setServerInput(e.target.value)}
                                    placeholder="http://192.168.1.10:8088"
                                    readOnly={isTV}
                                    tabIndex={isTV ? -1 : 0}
                                    className="bg-zinc-950 border-zinc-700 font-mono text-sm text-white"
                                />
                                <Button
                                    ref={setButtonRef('SERVER_CONNECT_BTN')}
                                    type="button"
                                    variant="default"
                                    disabled={isConnecting}
                                    onClick={() => void handleConnect(serverInput)}
                                    className={cn(
                                        'shrink-0 px-4 cursor-pointer transition-all',
                                        focusedKey === 'SERVER_CONNECT_BTN' && 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900'
                                    )}
                                >
                                    {isConnecting ? <Loader2 className="size-4 animate-spin" /> : 'Connect'}
                                </Button>
                            </div>

                            {status && (
                                <p
                                    className={cn(
                                        'text-xs px-1',
                                        status.type === 'error' ? 'text-rose-400' : 'text-zinc-300'
                                    )}
                                >
                                    {status.text}
                                </p>
                            )}

                            {recentServers.length > 0 && (
                                <div className="space-y-1.5">
                                    <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                                        Recent Servers
                                    </p>
                                    <div className="flex flex-col gap-1.5">
                                        {recentServers.map((url, idx) => {
                                            const key = `SERVER_RECENT_${idx}`
                                            const isCurrent = url === currentOrigin
                                            return (
                                                <Button
                                                    key={url}
                                                    ref={setButtonRef(key)}
                                                    type="button"
                                                    variant="ghost"
                                                    onClick={() => {
                                                        setServerInput(url)
                                                        if (!isCurrent) {
                                                            void handleConnect(url)
                                                        }
                                                    }}
                                                    className={cn(
                                                        'h-10 justify-between px-3 font-mono text-xs bg-white/5 hover:bg-white/15 cursor-pointer transition-all',
                                                        focusedKey === key && 'ring-2 ring-white bg-white/20 text-white'
                                                    )}
                                                >
                                                    <span className="truncate">{url}</span>
                                                    {isCurrent && (
                                                        <span className="inline-flex items-center gap-1 text-[11px] font-sans text-emerald-400 shrink-0 ml-2">
                                                            <CheckCircle2 className="size-3.5" /> Current
                                                        </span>
                                                    )}
                                                </Button>
                                            )
                                        })}
                                    </div>
                                </div>
                            )}

                            {isTV && (
                                <div className="space-y-1.5 pt-1">
                                    {TV_SERVER_KEYS.map((row, rIdx) => (
                                        <div key={rIdx} className="grid grid-cols-10 gap-1.5">
                                            {row.map((ch) => {
                                                const key = `SERVER_KEY_${ch}`
                                                return (
                                                    <Button
                                                        key={ch}
                                                        ref={setButtonRef(key)}
                                                        type="button"
                                                        variant="ghost"
                                                        onClick={() => setServerInput((prev) => prev + ch)}
                                                        className={cn(
                                                            'h-9 px-0 font-mono text-sm bg-zinc-800/90 hover:bg-zinc-700 cursor-pointer transition-all',
                                                            focusedKey === key && 'ring-2 ring-white bg-white! text-black!'
                                                        )}
                                                    >
                                                        {ch}
                                                    </Button>
                                                )
                                            })}
                                        </div>
                                    ))}
                                    <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                                        <Button
                                            ref={setButtonRef('SERVER_KEY_HTTP')}
                                            type="button"
                                            variant="ghost"
                                            onClick={() => setServerInput('http://')}
                                            className={cn(
                                                'h-9 font-mono text-xs bg-zinc-800/90 hover:bg-zinc-700 cursor-pointer transition-all',
                                                focusedKey === 'SERVER_KEY_HTTP' && 'ring-2 ring-white bg-white! text-black!'
                                            )}
                                        >
                                            http://
                                        </Button>
                                        <Button
                                            ref={setButtonRef('SERVER_KEY_CLEAR')}
                                            type="button"
                                            variant="ghost"
                                            onClick={() => setServerInput('')}
                                            className={cn(
                                                'h-9 text-xs bg-zinc-800/90 hover:bg-zinc-700 cursor-pointer transition-all',
                                                focusedKey === 'SERVER_KEY_CLEAR' && 'ring-2 ring-white bg-white! text-black!'
                                            )}
                                        >
                                            Clear
                                        </Button>
                                        <Button
                                            ref={setButtonRef('SERVER_KEY_BACKSPACE')}
                                            type="button"
                                            variant="ghost"
                                            onClick={() => setServerInput((prev) => prev.slice(0, -1))}
                                            className={cn(
                                                'h-9 gap-1.5 text-xs bg-zinc-800/90 hover:bg-zinc-700 cursor-pointer transition-all',
                                                focusedKey === 'SERVER_KEY_BACKSPACE' && 'ring-2 ring-white bg-white! text-black!'
                                            )}
                                        >
                                            <Delete className="size-3.5" /> Backspace
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    )
}
