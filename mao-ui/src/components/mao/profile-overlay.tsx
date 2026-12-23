import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, Delete, Globe, Loader2, LogOut, Server, Subtitles, User, Users } from 'lucide-react'
import { cn } from 'cn'
import { OverlayContainer } from '#components/mao/overlay-container'
import { MaoScrollArea } from '#components/mao/perf-components/mao-scrollarea'
import { Input } from '#components/ui/input'
import { useAuth } from '../../context/auth'
import { isWebOS } from '#lib/platform'
import {
    FocusContext,
    SpatialNavigation,
    doesFocusableExist,
    setFocus,
    useFocusable,
} from '#lib/spatial-navigation'
import { useUpdateProfile } from '../../api/generated/hooks/useUpdateProfile'
import type { SubtitlePreferences } from '../../api/generated/types/SubtitlePreferences'

const RECENT_SERVERS_KEY = 'mao_recent_servers'

const TV_SERVER_KEYS: string[][] = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'],
    ['k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't'],
    ['u', 'v', 'w', 'x', 'y', 'z', '.', ':', '/', '-'],
]

const TRANSPARENCY_STEPS = [0, 20, 40, 60, 80, 100] as const

const SUBTITLE_LANGUAGES = [
    { code: 'en', label: 'English' },
    { code: 'ja', label: 'Japanese' },
    { code: 'es', label: 'Spanish' },
    { code: 'fr', label: 'French' },
    { code: 'de', label: 'German' },
    { code: 'ko', label: 'Korean' },
    { code: 'hi', label: 'Hindi' },
    { code: 'ta', label: 'Tamil' },
    { code: 'ml', label: 'Malayalam' },
    { code: 'te', label: 'Telugu' },
    { code: 'zh', label: 'Chinese' },
    { code: 'pt', label: 'Portuguese' },
    { code: 'it', label: 'Italian' },
    { code: 'ar', label: 'Arabic' },
] as const

type OptionGroup = 'account' | 'subtitles' | 'server'

function loadRecentServers(currentOrigin: string): string[] {
    try {
        const raw = localStorage.getItem(RECENT_SERVERS_KEY)
        const parsed: string[] = raw ? JSON.parse(raw) : []
        const deduped = Array.from(new Set([currentOrigin, ...parsed].filter(Boolean)))
        return deduped.slice(0, 6)
    } catch {
        return currentOrigin ? [currentOrigin] : []
    }
}

function saveRecentServer(url: string): string[] {
    try {
        const raw = localStorage.getItem(RECENT_SERVERS_KEY)
        const parsed: string[] = raw ? JSON.parse(raw) : []
        const next = Array.from(new Set([url, ...parsed].filter(Boolean))).slice(0, 6)
        localStorage.setItem(RECENT_SERVERS_KEY, JSON.stringify(next))
        return next
    } catch {
        return [url]
    }
}

async function probeServer(origin: string): Promise<boolean> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    try {
        const res = await fetch(`${origin}/api/auth/status`, {
            method: 'GET',
            signal: controller.signal,
        })
        clearTimeout(timer)
        return res.ok
    } catch {
        clearTimeout(timer)
        return false
    }
}

function OverlayOptionButton({
    focusKey,
    onPress,
    onFocus,
    onArrowPress,
    selected = false,
    variant = 'default',
    className,
    children,
}: {
    focusKey: string
    onPress: () => void
    onFocus?: () => void
    onArrowPress?: (direction: string) => boolean
    selected?: boolean
    variant?: 'default' | 'danger'
    className?: string
    children: ReactNode
}) {
    const { ref, focused } = useFocusable<HTMLButtonElement>({
        focusKey,
        onEnterPress: onPress,
        onFocus: () => {
            onFocus?.()
            ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        },
        onArrowPress,
    })

    return (
        <button
            ref={ref}
            type="button"
            tabIndex={-1}
            onClick={onPress}
            className={cn(
                'flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-all cursor-pointer select-none',
                variant === 'danger'
                    ? 'border-rose-500/20 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
                    : selected
                      ? 'border-amber-400/70 bg-amber-400/15 text-amber-200'
                      : 'border-zinc-800/80 bg-zinc-900/70 text-zinc-200 hover:bg-zinc-800/90',
                focused && 'border-white bg-white text-black ring-2 ring-white',
                className
            )}
        >
            {children}
        </button>
    )
}

export interface ProfileOverlayProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    onSwitchProfile: () => void
    onSignOut: () => void
}

export function ProfileOverlay({
    open,
    onOpenChange,
    onSwitchProfile,
    onSignOut,
}: ProfileOverlayProps) {
    if (!open) return null
    return (
        <ProfileOverlayContent
            onOpenChange={onOpenChange}
            onSwitchProfile={onSwitchProfile}
            onSignOut={onSignOut}
        />
    )
}

function ProfileOverlayContent({
    onOpenChange,
    onSwitchProfile,
    onSignOut,
}: Omit<ProfileOverlayProps, 'open'>) {
    const isTV = isWebOS()
    const { activeProfile, selectProfile } = useAuth()
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''

    const [activeGroup, setActiveGroup] = useState<OptionGroup>('account')
    const [serverInput, setServerInput] = useState(currentOrigin)
    const [recentServers, setRecentServers] = useState<string[]>(() => loadRecentServers(currentOrigin))
    const [serverStatus, setServerStatus] = useState<{ type: 'error' | 'info'; text: string } | null>(null)
    const [isConnecting, setIsConnecting] = useState(false)
    const [savedAt, setSavedAt] = useState<number | null>(null)
    const inputRef = useRef<HTMLInputElement | null>(null)

    const initialPrefs: SubtitlePreferences = useMemo(
        () => ({
            style: activeProfile?.subtitle_preferences?.style ?? 'white_on_black',
            bg_transparency: activeProfile?.subtitle_preferences?.bg_transparency ?? 20,
            preferred_languages: activeProfile?.subtitle_preferences?.preferred_languages ?? [],
            prefer_sdh: activeProfile?.subtitle_preferences?.prefer_sdh ?? false,
        }),
        [activeProfile?.subtitle_preferences]
    )
    const [draftPrefs, setDraftPrefs] = useState<SubtitlePreferences | null>(null)
    const subPrefs = draftPrefs ?? initialPrefs

    const updateProfileMutation = useUpdateProfile()

    const persistSubtitlePrefs = useCallback(
        async (next: SubtitlePreferences) => {
            setDraftPrefs(next)
            if (!activeProfile) return
            try {
                const updated = await updateProfileMutation.mutateAsync({
                    path: { id: activeProfile.id },
                    body: { subtitle_preferences: next },
                })
                selectProfile(updated)
                setDraftPrefs(null)
                setSavedAt(Date.now())
            } catch (err) {
                console.error('Failed to save subtitle preferences:', err)
            }
        },
        [activeProfile, selectProfile, updateProfileMutation]
    )

    useEffect(() => {
        if (!savedAt) return
        const timer = setTimeout(() => setSavedAt(null), 2000)
        return () => clearTimeout(timer)
    }, [savedAt])

    const groups = useMemo<Array<{ id: OptionGroup; label: string; icon: ReactNode }>>(() => {
        const list: Array<{ id: OptionGroup; label: string; icon: ReactNode }> = [
            { id: 'account', label: 'Account', icon: <User className="size-4 shrink-0" /> },
            { id: 'subtitles', label: 'Subtitles', icon: <Subtitles className="size-4 shrink-0" /> },
        ]
        if (isTV) {
            list.push({ id: 'server', label: 'Server', icon: <Server className="size-4 shrink-0" /> })
        }
        return list
    }, [isTV])

    const focusRightPanel = useCallback((group: OptionGroup) => {
        const target =
            group === 'account'
                ? 'PROFILE_OPT_SWITCH_PROFILE'
                : group === 'subtitles'
                  ? 'PROFILE_SUB_STYLE_WHITE'
                  : 'PROFILE_SERVER_CONNECT'
        if (doesFocusableExist(target)) {
            void setFocus(target)
            return true
        }
        return false
    }, [])

    useEffect(() => {
        const timer = setTimeout(() => {
            void SpatialNavigation.updateAllLayouts()
            if (doesFocusableExist('PROFILE_GROUP_account')) {
                void setFocus('PROFILE_GROUP_account')
            }
        }, 60)
        return () => clearTimeout(timer)
    }, [])

    useEffect(() => {
        const timer = setTimeout(() => {
            void SpatialNavigation.updateAllLayouts()
        }, 50)
        return () => clearTimeout(timer)
    }, [activeGroup])

    const handleConnectServer = useCallback(
        async (rawUrl: string) => {
            const trimmed = rawUrl.trim().replace(/\/+$/, '')
            if (!trimmed) {
                setServerStatus({ type: 'error', text: 'Enter a server URL (e.g. http://192.168.1.10:8088)' })
                return
            }
            const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
            try {
                const parsed = new URL(normalized)
                const origin = parsed.origin
                setIsConnecting(true)
                setServerStatus({ type: 'info', text: `Checking ${origin}...` })
                const ok = await probeServer(origin)
                if (!ok) {
                    setIsConnecting(false)
                    setServerStatus({ type: 'error', text: `Could not reach Mao server at ${origin}` })
                    return
                }
                const updated = saveRecentServer(origin)
                setRecentServers(updated)
                window.location.href = `${origin}/`
            } catch {
                setIsConnecting(false)
                setServerStatus({ type: 'error', text: 'Invalid URL format' })
            }
        },
        []
    )

    const toggleLanguage = useCallback(
        (code: string) => {
            const current = subPrefs.preferred_languages ?? []
            const exists = current.includes(code)
            const nextLangs = exists ? current.filter((c) => c !== code) : [...current, code]
            void persistSubtitlePrefs({ ...subPrefs, preferred_languages: nextLangs })
        },
        [persistSubtitlePrefs, subPrefs]
    )

    const { ref: rightPanelRef, focusKey: rightPanelFocusKey } = useFocusable({
        focusKey: 'PROFILE_RIGHT_PANEL',
        trackChildren: true,
        saveLastFocusedChild: true,
    })

    const previewAlpha = (100 - (subPrefs.bg_transparency ?? 20)) / 100
    const isYellow = subPrefs.style === 'yellow_on_black'

    return (
        <OverlayContainer
            focusKey="PROFILE_OVERLAY"
            backFocusKey="PROFILE_OVERLAY_BACK"
            title={activeProfile?.name || 'Profile'}
            description="Account, subtitle preferences, and server settings"
            onClose={() => onOpenChange(false)}
            onBackArrowPress={(direction) => {
                if (direction === 'down') {
                    void setFocus(`PROFILE_GROUP_${activeGroup}`)
                    return false
                }
                if (direction === 'right') {
                    return !focusRightPanel(activeGroup)
                }
                return true
            }}
        >
            <div className="flex h-full w-full flex-col gap-8 px-8 pt-28 pb-10 lg:flex-row lg:px-16">
                {/* Left Column: Option Group Buttons */}
                <aside className="flex w-full shrink-0 flex-col gap-2.5 lg:w-72">
                    {groups.map((group, idx) => (
                        <OverlayOptionButton
                            key={group.id}
                            focusKey={`PROFILE_GROUP_${group.id}`}
                            selected={activeGroup === group.id}
                            onFocus={() => setActiveGroup(group.id)}
                            onPress={() => {
                                setActiveGroup(group.id)
                                focusRightPanel(group.id)
                            }}
                            onArrowPress={(direction) => {
                                if (direction === 'up' && idx === 0) {
                                    void setFocus('PROFILE_OVERLAY_BACK')
                                    return false
                                }
                                if (direction === 'down' && idx === groups.length - 1) {
                                    return false
                                }
                                if (direction === 'right') {
                                    focusRightPanel(group.id)
                                    return false
                                }
                                if (direction === 'left') {
                                    return false
                                }
                                return true
                            }}
                            className="h-14 w-full text-base"
                        >
                            {group.icon}
                            <span>{group.label}</span>
                        </OverlayOptionButton>
                    ))}
                </aside>

                {/* Right Column: Active Group Options */}
                <FocusContext.Provider value={rightPanelFocusKey}>
                    <section
                        ref={rightPanelRef}
                        className="flex min-h-0 flex-1 flex-col rounded-2xl border border-zinc-800/70 bg-zinc-950/60 p-6"
                    >
                        <MaoScrollArea className="h-full min-h-0 flex-1" contentClassName="space-y-6 px-2 pt-1 pb-12">
                            {activeGroup === 'account' && (
                                <div className="space-y-4 max-w-xl">
                                    <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-4 py-3 text-sm text-zinc-400">
                                        Connected to <span className="font-mono text-zinc-200">{currentOrigin}</span>
                                    </div>

                                    <div className="flex flex-col gap-3">
                                        <OverlayOptionButton
                                            focusKey="PROFILE_OPT_SWITCH_PROFILE"
                                            onPress={() => {
                                                onOpenChange(false)
                                                onSwitchProfile()
                                            }}
                                            onArrowPress={(direction) => {
                                                if (direction === 'left') {
                                                    void setFocus('PROFILE_GROUP_account')
                                                    return false
                                                }
                                                if (direction === 'up') {
                                                    void setFocus('PROFILE_OVERLAY_BACK')
                                                    return false
                                                }
                                                return true
                                            }}
                                            className="h-14 text-base"
                                        >
                                            <Users className="size-5 shrink-0" />
                                            <span>Switch Profile</span>
                                        </OverlayOptionButton>

                                        <OverlayOptionButton
                                            focusKey="PROFILE_OPT_SIGN_OUT"
                                            variant="danger"
                                            onPress={() => {
                                                onOpenChange(false)
                                                onSignOut()
                                            }}
                                            onArrowPress={(direction) => {
                                                if (direction === 'left') {
                                                    void setFocus('PROFILE_GROUP_account')
                                                    return false
                                                }
                                                if (direction === 'down') return false
                                                return true
                                            }}
                                            className="h-14 text-base"
                                        >
                                            <LogOut className="size-5 shrink-0" />
                                            <span>Sign Out</span>
                                        </OverlayOptionButton>
                                    </div>
                                </div>
                            )}

                            {activeGroup === 'subtitles' && (
                                <div className="space-y-6 max-w-3xl">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <h3 className="text-lg font-semibold text-white">Subtitle Preferences</h3>
                                            <p className="text-xs text-zinc-400">
                                                Applies to newly started streams and subtitle rendering.
                                            </p>
                                        </div>
                                        {savedAt && (
                                            <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300">
                                                <Check className="size-3.5" />
                                                Saved
                                            </span>
                                        )}
                                    </div>

                                    {/* Live Subtitle Preview */}
                                    <div className="flex h-24 items-center justify-center rounded-xl border border-zinc-800/80 bg-gradient-to-br from-zinc-800 via-zinc-900 to-black p-4">
                                        <span
                                            style={{
                                                backgroundColor: `rgba(0, 0, 0, ${previewAlpha})`,
                                            }}
                                            className={cn(
                                                'rounded-lg px-4 py-1.5 text-lg font-medium shadow-md',
                                                previewAlpha > 0 && 'backdrop-blur-[2px]',
                                                isYellow ? 'text-yellow-300' : 'text-white'
                                            )}
                                        >
                                            The quick brown fox jumps over the lazy dog.
                                        </span>
                                    </div>

                                    {/* Style */}
                                    <div className="space-y-2.5">
                                        <div className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                            Text Style
                                        </div>
                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                            <OverlayOptionButton
                                                focusKey="PROFILE_SUB_STYLE_WHITE"
                                                selected={subPrefs.style !== 'yellow_on_black'}
                                                onPress={() =>
                                                    void persistSubtitlePrefs({ ...subPrefs, style: 'white_on_black' })
                                                }
                                                onArrowPress={(direction) => {
                                                    if (direction === 'left') {
                                                        void setFocus('PROFILE_GROUP_subtitles')
                                                        return false
                                                    }
                                                    if (direction === 'up') {
                                                        void setFocus('PROFILE_OVERLAY_BACK')
                                                        return false
                                                    }
                                                    if (direction === 'down') {
                                                        void setFocus(`PROFILE_SUB_TRANS_${subPrefs.bg_transparency ?? 20}`)
                                                        return false
                                                    }
                                                    return true
                                                }}
                                            >
                                                <span className="inline-block size-4 rounded-full border border-zinc-600 bg-white" />
                                                <span>White on Black</span>
                                            </OverlayOptionButton>

                                            <OverlayOptionButton
                                                focusKey="PROFILE_SUB_STYLE_YELLOW"
                                                selected={subPrefs.style === 'yellow_on_black'}
                                                onPress={() =>
                                                    void persistSubtitlePrefs({ ...subPrefs, style: 'yellow_on_black' })
                                                }
                                                onArrowPress={(direction) => {
                                                    if (direction === 'up') {
                                                        void setFocus('PROFILE_OVERLAY_BACK')
                                                        return false
                                                    }
                                                    if (direction === 'down') {
                                                        void setFocus(`PROFILE_SUB_TRANS_${subPrefs.bg_transparency ?? 20}`)
                                                        return false
                                                    }
                                                    return true
                                                }}
                                            >
                                                <span className="inline-block size-4 rounded-full border border-zinc-600 bg-yellow-300" />
                                                <span>Yellow on Black</span>
                                            </OverlayOptionButton>
                                        </div>
                                    </div>

                                    {/* Background Transparency */}
                                    <div className="space-y-2.5">
                                        <div className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                            Background Transparency
                                        </div>
                                        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                                            {TRANSPARENCY_STEPS.map((step, idx) => (
                                                <OverlayOptionButton
                                                    key={step}
                                                    focusKey={`PROFILE_SUB_TRANS_${step}`}
                                                    selected={(subPrefs.bg_transparency ?? 20) === step}
                                                    onPress={() =>
                                                        void persistSubtitlePrefs({ ...subPrefs, bg_transparency: step })
                                                    }
                                                    onArrowPress={(direction) => {
                                                        if (direction === 'left' && idx === 0) {
                                                            void setFocus('PROFILE_GROUP_subtitles')
                                                            return false
                                                        }
                                                        return true
                                                    }}
                                                    className="justify-center px-3 py-2.5"
                                                >
                                                    <span>{step}%</span>
                                                </OverlayOptionButton>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Prefer SDH */}
                                    <div className="space-y-2.5">
                                        <div className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                            Accessibility
                                        </div>
                                        <OverlayOptionButton
                                            focusKey="PROFILE_SUB_SDH"
                                            selected={Boolean(subPrefs.prefer_sdh)}
                                            onPress={() =>
                                                void persistSubtitlePrefs({
                                                    ...subPrefs,
                                                    prefer_sdh: !subPrefs.prefer_sdh,
                                                })
                                            }
                                            onArrowPress={(direction) => {
                                                if (direction === 'left') {
                                                    void setFocus('PROFILE_GROUP_subtitles')
                                                    return false
                                                }
                                                if (direction === 'up') {
                                                    void setFocus(`PROFILE_SUB_TRANS_${subPrefs.bg_transparency ?? 20}`)
                                                    return false
                                                }
                                                return true
                                            }}
                                            className="w-full justify-between"
                                        >
                                            <div>
                                                <div>Prefer SDH Subtitles</div>
                                                <div className="text-xs opacity-70">
                                                    Prioritize Subtitles for the Deaf and Hard of Hearing when auto-selecting
                                                </div>
                                            </div>
                                            <span
                                                className={cn(
                                                    'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                                                    subPrefs.prefer_sdh
                                                        ? 'bg-amber-400 text-black'
                                                        : 'bg-zinc-800 text-zinc-400'
                                                )}
                                            >
                                                {subPrefs.prefer_sdh ? 'ON' : 'OFF'}
                                            </span>
                                        </OverlayOptionButton>
                                    </div>

                                    {/* Preferred Languages */}
                                    <div className="space-y-2.5">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                                Preferred Languages (Priority Order)
                                            </span>
                                            {(subPrefs.preferred_languages?.length ?? 0) > 0 && (
                                                <span className="text-xs text-zinc-500">
                                                    Select to add/remove priority
                                                </span>
                                            )}
                                        </div>
                                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                                            {SUBTITLE_LANGUAGES.map((lang, idx) => {
                                                const priorityIdx = (subPrefs.preferred_languages ?? []).indexOf(lang.code)
                                                const isSelected = priorityIdx !== -1
                                                return (
                                                    <OverlayOptionButton
                                                        key={lang.code}
                                                        focusKey={`PROFILE_SUB_LANG_${lang.code}`}
                                                        selected={isSelected}
                                                        onPress={() => toggleLanguage(lang.code)}
                                                        onArrowPress={(direction) => {
                                                            const cols =
                                                                typeof window !== 'undefined'
                                                                    ? window.innerWidth >= 1024
                                                                        ? 4
                                                                        : window.innerWidth >= 640
                                                                          ? 3
                                                                          : 2
                                                                    : 4
                                                            if (direction === 'left' && idx % cols === 0) {
                                                                void setFocus('PROFILE_GROUP_subtitles')
                                                                return false
                                                            }
                                                            return true
                                                        }}
                                                        className="justify-between px-3 py-2.5"
                                                    >
                                                        <span className="flex items-center gap-2 truncate">
                                                            <Globe className="size-3.5 shrink-0 opacity-70" />
                                                            <span className="truncate">{lang.label}</span>
                                                        </span>
                                                        {isSelected && (
                                                            <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-black">
                                                                #{priorityIdx + 1}
                                                            </span>
                                                        )}
                                                    </OverlayOptionButton>
                                                )
                                            })}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {activeGroup === 'server' && isTV && (
                                <div className="space-y-5 max-w-2xl">
                                    <div>
                                        <h3 className="text-lg font-semibold text-white">Switch Server</h3>
                                        <p className="text-xs text-zinc-400">
                                            Connect this TV client to another Mao server on your network.
                                        </p>
                                    </div>

                                    <div className="flex gap-2">
                                        <Input
                                            ref={inputRef}
                                            value={serverInput}
                                            onChange={(e) => setServerInput(e.target.value)}
                                            placeholder="http://192.168.1.10:8088"
                                            readOnly
                                            tabIndex={-1}
                                            className="bg-zinc-950 border-zinc-700 text-sm text-white"
                                        />
                                        <OverlayOptionButton
                                            focusKey="PROFILE_SERVER_CONNECT"
                                            onPress={() => void handleConnectServer(serverInput)}
                                            onArrowPress={(direction) => {
                                                if (direction === 'left') {
                                                    void setFocus('PROFILE_GROUP_server')
                                                    return false
                                                }
                                                if (direction === 'up') {
                                                    void setFocus('PROFILE_OVERLAY_BACK')
                                                    return false
                                                }
                                                return true
                                            }}
                                            className="shrink-0 px-5"
                                        >
                                            {isConnecting ? <Loader2 className="size-4 animate-spin" /> : 'Connect'}
                                        </OverlayOptionButton>
                                    </div>

                                    {serverStatus && (
                                        <div
                                            className={cn(
                                                'rounded-lg border px-3 py-2 text-xs',
                                                serverStatus.type === 'error'
                                                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                                                    : 'border-zinc-700 bg-zinc-800/60 text-zinc-300'
                                            )}
                                        >
                                            {serverStatus.text}
                                        </div>
                                    )}

                                    {recentServers.length > 0 && (
                                        <div className="space-y-2">
                                            <div className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                                                Recent Servers
                                            </div>
                                            <div className="flex flex-col gap-2">
                                                {recentServers.map((url, idx) => (
                                                    <OverlayOptionButton
                                                        key={url}
                                                        focusKey={`PROFILE_SERVER_RECENT_${idx}`}
                                                        selected={url === currentOrigin}
                                                        onPress={() => {
                                                            setServerInput(url)
                                                            void handleConnectServer(url)
                                                        }}
                                                        onArrowPress={(direction) => {
                                                            if (direction === 'left') {
                                                                void setFocus('PROFILE_GROUP_server')
                                                                return false
                                                            }
                                                            return true
                                                        }}
                                                        className="justify-between text-xs"
                                                    >
                                                        <span className="truncate">{url}</span>
                                                        {url === currentOrigin && (
                                                            <span className="text-xs text-zinc-400">
                                                                Current
                                                            </span>
                                                        )}
                                                    </OverlayOptionButton>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    <div className="space-y-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-3">
                                        {TV_SERVER_KEYS.map((row) => (
                                            <div key={row.join('')} className="grid grid-cols-10 gap-1.5">
                                                {row.map((ch) => (
                                                    <OverlayOptionButton
                                                        key={ch}
                                                        focusKey={`PROFILE_SERVER_KEY_${ch}`}
                                                        onPress={() => setServerInput((prev) => prev + ch)}
                                                        className="h-9 justify-center px-0 py-0 text-xs"
                                                    >
                                                        {ch}
                                                    </OverlayOptionButton>
                                                ))}
                                            </div>
                                        ))}
                                        <div className="grid grid-cols-3 gap-1.5 pt-1">
                                            <OverlayOptionButton
                                                focusKey="PROFILE_SERVER_KEY_HTTP"
                                                onPress={() => setServerInput('http://')}
                                                className="h-9 justify-center px-2 py-0 text-xs"
                                            >
                                                http://
                                            </OverlayOptionButton>
                                            <OverlayOptionButton
                                                focusKey="PROFILE_SERVER_KEY_CLEAR"
                                                onPress={() => setServerInput('')}
                                                className="h-9 justify-center px-2 py-0 text-xs"
                                            >
                                                Clear
                                            </OverlayOptionButton>
                                            <OverlayOptionButton
                                                focusKey="PROFILE_SERVER_KEY_BACKSPACE"
                                                onPress={() => setServerInput((prev) => prev.slice(0, -1))}
                                                className="h-9 justify-center px-2 py-0 text-xs"
                                            >
                                                <Delete className="size-3.5" />
                                                <span>Del</span>
                                            </OverlayOptionButton>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </MaoScrollArea>
                    </section>
                </FocusContext.Provider>
            </div>
        </OverlayContainer>
    )
}
