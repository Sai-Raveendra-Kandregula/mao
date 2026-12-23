import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState, useRef, useEffect, useCallback } from 'react'
import { PawPrintIcon, Lock, LogOut, Plus, Delete } from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { PinCodeInput } from '#components/mao/pin-code-input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '#components/ui/dialog'
import { useGetProfiles } from '../../api/generated/hooks/useGetProfiles'
import { useCreateProfile } from '../../api/generated/hooks/useCreateProfile'
import { useSelectProfile } from '../../api/generated/hooks/useSelectProfile'
import { useVerifyProfilePIN } from '../../api/generated/hooks/useVerifyProfilePIN'
import type { ProfileItem } from '../../api/generated/types/ProfileItem'
import { useAuth } from '../../context/auth'
import { useHeaderContext } from '../../context/header'
import { useDocumentTitle } from '#hooks/use-document-title'
import {
  useFocusable,
  FocusContext,
  setFocus,
  doesFocusableExist,
} from '../../lib/spatial-navigation'
import { isWebOS } from '../../lib/platform'
import { cn } from 'cn'

export const Route = createFileRoute('/profiles/')({
  component: ProfilesPage,
})

function ProfilePinDialog({
  open,
  profile,
  onClose,
  onSuccess,
}: {
  open: boolean
  profile: ProfileItem | null
  onClose: () => void
  onSuccess: (profile: ProfileItem) => void
}) {
  const [pin, setPin] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [shake, setShake] = useState(false)
  const verifyMutation = useVerifyProfilePIN()

  const { ref: dialogRef, focusKey: dialogFocusKey } = useFocusable({
    focusKey: 'PIN_DIALOG_CONTAINER',
    isFocusBoundary: true,
    focusable: open,
    trackChildren: true,
  })

  // Reset state when opening
  useEffect(() => {
    if (open) {
      setPin('')
      setErrorMsg(null)
      const timer = setTimeout(() => {
        setFocus('KEYPAD_1')
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [open])

  const submitPin = useCallback(
    async (pinToVerify: string) => {
      if (!profile) return
      setErrorMsg(null)

      try {
        const res = await verifyMutation.mutateAsync({
          path: { id: profile.id },
          body: { pin: pinToVerify },
        })
        onSuccess(res.profile)
      } catch (err: any) {
        setErrorMsg('Incorrect PIN')
        setShake(true)
        setTimeout(() => setShake(false), 500)
        setPin('')
      }
    },
    [profile, verifyMutation, onSuccess]
  )

  const handleDigit = useCallback(
    (digit: string) => {
      if (pin.length >= 4) return
      const nextPin = pin + digit
      setPin(nextPin)
      if (nextPin.length === 4) {
        submitPin(nextPin)
      }
    },
    [pin, submitPin]
  )

  const handleDelete = useCallback(() => {
    setPin((prev) => prev.slice(0, -1))
    setErrorMsg(null)
  }, [])

  const handleClear = useCallback(() => {
    setPin('')
    setErrorMsg(null)
  }, [])

  // Listen for physical TV remote number keys (0-9) and Back button
  useEffect(() => {
    if (!open) return

    const handleKeyDown = (e: KeyboardEvent) => {
      const keyCode = e.keyCode

      // WebOS Back (461) or Escape (27)
      if (keyCode === 461 || keyCode === 27 || e.key === 'Escape' || e.key === 'Back') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }

      // Backspace
      if (e.key === 'Backspace' || keyCode === 8) {
        e.preventDefault()
        handleDelete()
        return
      }

      // Number keys 0-9 (standard 48-57, numpad 96-105)
      let digit: string | null = null
      if (keyCode >= 48 && keyCode <= 57) {
        digit = String(keyCode - 48)
      } else if (keyCode >= 96 && keyCode <= 105) {
        digit = String(keyCode - 96)
      } else if (/^[0-9]$/.test(e.key)) {
        digit = e.key
      }

      if (digit !== null) {
        e.preventDefault()
        e.stopPropagation()
        handleDigit(digit)
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, onClose, handleDigit, handleDelete])

  const renderKey = (label: string | React.ReactNode, focusKey: string, onClick: () => void) => {
    return (
      <KeypadButton focusKey={focusKey} onClick={onClick}>
        {label}
      </KeypadButton>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent showCloseButton={false} className="max-w-xs p-6 rounded-2xl shadow-2xl bg-zinc-900 border-white/10">
        <FocusContext.Provider value={dialogFocusKey}>
          <div ref={dialogRef} className="flex flex-col items-center gap-5 text-white">
            <DialogHeader className="flex flex-col items-center gap-1 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-foreground text-lg font-bold mb-1">
                {profile?.name ? profile.name[0].toUpperCase() : 'P'}
              </div>
              <DialogTitle className="text-lg font-bold">
                Enter PIN for {profile?.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-400">
                {isWebOS()
                  ? 'Use your TV remote number keys or D-pad keypad'
                  : 'Enter your 4-digit profile PIN'}
              </DialogDescription>
            </DialogHeader>

            {/* 4 PIN indicators */}
            <div className={cn('flex items-center gap-3 my-1 transition-transform', shake && 'animate-shake')}>
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className={cn(
                    'h-4 w-4 rounded-full border-2 transition-all',
                    i < pin.length
                      ? 'border-white bg-white scale-110 shadow-lg'
                      : i === pin.length
                      ? 'border-white/60 bg-transparent scale-105'
                      : 'border-white/20 bg-transparent'
                  )}
                />
              ))}
            </div>

            {errorMsg && (
              <p className="text-xs font-semibold text-red-400 -mt-2">{errorMsg}</p>
            )}

            {/* On-screen Keypad */}
            <div className="grid grid-cols-3 gap-2 w-full max-w-[240px]">
              {renderKey('1', 'KEYPAD_1', () => handleDigit('1'))}
              {renderKey('2', 'KEYPAD_2', () => handleDigit('2'))}
              {renderKey('3', 'KEYPAD_3', () => handleDigit('3'))}
              {renderKey('4', 'KEYPAD_4', () => handleDigit('4'))}
              {renderKey('5', 'KEYPAD_5', () => handleDigit('5'))}
              {renderKey('6', 'KEYPAD_6', () => handleDigit('6'))}
              {renderKey('7', 'KEYPAD_7', () => handleDigit('7'))}
              {renderKey('8', 'KEYPAD_8', () => handleDigit('8'))}
              {renderKey('9', 'KEYPAD_9', () => handleDigit('9'))}
              {renderKey('Clear', 'KEYPAD_CLEAR', handleClear)}
              {renderKey('0', 'KEYPAD_0', () => handleDigit('0'))}
              {renderKey(<Delete className="h-4 w-4" />, 'KEYPAD_BACKSPACE', handleDelete)}
            </div>

            <Button
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="text-xs text-zinc-400 hover:bg-white/10! hover:text-white cursor-pointer mt-1"
            >
              Cancel
            </Button>
          </div>
        </FocusContext.Provider>
      </DialogContent>
    </Dialog>
  )
}

function KeypadButton({
  children,
  focusKey,
  onClick,
}: {
  children: React.ReactNode
  focusKey: string
  onClick: () => void
}) {
  const { ref, focused } = useFocusable({
    focusKey,
    onEnterPress: onClick,
  })

  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={cn(
        'flex h-12 w-full items-center justify-center rounded-xl bg-zinc-800/80 text-base font-semibold text-white transition-all cursor-pointer border border-white/5',
        focused && 'ring-2 ring-white bg-white text-black scale-105 shadow-lg'
      )}
    >
      {children}
    </button>
  )
}

function AddProfileDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (profile: ProfileItem) => void
}) {
  const [name, setName] = useState('')
  const [pin, setPin] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const createMutation = useCreateProfile()

  const nameInputRef = useRef<HTMLInputElement>(null)
  const pinInputRef = useRef<HTMLInputElement>(null)

  const { ref: dialogRef, focusKey: dialogFocusKey } = useFocusable({
    focusKey: 'ADD_PROFILE_DIALOG_CONTAINER',
    isFocusBoundary: true,
    focusable: open,
    trackChildren: true,
  })

  const { ref: nameFocusRef, focused: nameFocused } = useFocusable({
    focusKey: 'ADD_PROFILE_NAME',
    onEnterPress: () => nameInputRef.current?.focus(),
  })

  const { ref: pinFocusRef, focused: pinFocused } = useFocusable({
    focusKey: 'ADD_PROFILE_PIN',
    onEnterPress: () => pinInputRef.current?.focus(),
  })

  const { ref: submitFocusRef, focused: submitFocused } = useFocusable({
    focusKey: 'ADD_PROFILE_SUBMIT',
    onEnterPress: () => handleSubmit(),
  })

  const { ref: cancelFocusRef, focused: cancelFocused } = useFocusable({
    focusKey: 'ADD_PROFILE_CANCEL',
    onEnterPress: onClose,
  })

  useEffect(() => {
    if (open) {
      setName('')
      setPin('')
      setErrorMsg(null)
      const timer = setTimeout(() => {
        setFocus('ADD_PROFILE_NAME')
      }, 100)
      return () => clearTimeout(timer)
    }
  }, [open])

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setErrorMsg(null)

    if (!name.trim()) {
      setErrorMsg('Profile name is required')
      return
    }
    if (pin.trim() && pin.trim().length !== 4) {
      setErrorMsg('PIN must be exactly 4 digits')
      return
    }

    try {
      const res = await createMutation.mutateAsync({
        body: {
          name: name.trim(),
          avatar_color: '#888888',
          avatar_icon: 'user',
          is_admin: false,
          pin: pin.trim() ? pin.trim() : undefined,
        },
      })
      onCreated(res)
    } catch (err: any) {
      setErrorMsg(err?.data?.error || err.message || 'Failed to create profile')
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent showCloseButton={false} className="max-w-sm p-6 rounded-2xl shadow-2xl bg-zinc-900 border-white/10">
        <FocusContext.Provider value={dialogFocusKey}>
          <div ref={dialogRef} className="flex flex-col gap-4 text-white">
            <DialogHeader className="gap-1">
              <DialogTitle className="text-lg font-bold">Add Profile</DialogTitle>
              <DialogDescription className="text-xs text-zinc-400">
                Create a new viewer profile for personalized watching.
              </DialogDescription>
            </DialogHeader>

            {errorMsg && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-1.5 text-xs text-red-400">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">Profile Name</label>
                <div
                  ref={nameFocusRef}
                  className={cn('rounded-lg transition-all', nameFocused && 'ring-2 ring-white')}
                >
                  <Input
                    ref={nameInputRef}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Alex"
                    required
                    className="bg-zinc-800/60 border-white/10"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Optional 4-digit PIN
                </label>
                <div
                  ref={pinFocusRef}
                  className={cn('rounded-lg transition-all', pinFocused && 'ring-2 ring-white')}
                >
                  <PinCodeInput
                    inputRef={pinInputRef}
                    value={pin}
                    onChange={setPin}
                    onEnter={() => setFocus('ADD_PROFILE_SUBMIT')}
                    className="bg-zinc-800/60 border-white/10"
                  />
                </div>
              </div>

              <div className="mt-2 flex items-center justify-end gap-2">
                <Button
                  ref={cancelFocusRef}
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={onClose}
                  className={cn(
                    'cursor-pointer hover:bg-white/10! hover:text-white',
                    cancelFocused && 'ring-2 ring-white bg-white/15 text-white'
                  )}
                >
                  Cancel
                </Button>
                <Button
                  ref={submitFocusRef}
                  type="submit"
                  size="sm"
                  disabled={createMutation.isPending}
                  className={cn(
                    'bg-white text-black font-semibold cursor-pointer hover:bg-zinc-200',
                    submitFocused && 'ring-2 ring-white bg-white text-black'
                  )}
                >
                  {createMutation.isPending ? 'Creating...' : 'Create Profile'}
                </Button>
              </div>
            </form>
          </div>
        </FocusContext.Provider>
      </DialogContent>
    </Dialog>
  )
}

function ProfilesPage() {
  useDocumentTitle('Mao - Profiles')
  const navigate = useNavigate()
  const { setType } = useHeaderContext()
  const { selectProfile, token, logout } = useAuth()
  const { data: profiles, refetch } = useGetProfiles()
  const selectMutation = useSelectProfile()

  const [pinDialogOpen, setPinDialogOpen] = useState(false)
  const [selectedProfileForPin, setSelectedProfileForPin] = useState<ProfileItem | null>(null)
  const [addDialogOpen, setAddDialogOpen] = useState(false)

  useEffect(() => {
    setType('hidden')
    return () => setType('sticky')
  }, [setType])

  // Redirect if not authenticated
  useEffect(() => {
    if (!token && typeof window !== 'undefined' && !localStorage.getItem('mao_token')) {
      navigate({ to: '/auth/login' })
    }
  }, [token, navigate])

  const { ref: gridRef, focusKey: gridFocusKey } = useFocusable({
    focusKey: 'PROFILES_GRID',
    trackChildren: true,
  })

  // Initial focus on first profile card
  useEffect(() => {
    if (profiles && profiles.length > 0 && !pinDialogOpen && !addDialogOpen) {
      const timer = setTimeout(() => {
        const firstKey = `PROFILE_CARD_${profiles[0].id}`
        if (doesFocusableExist(firstKey)) {
          setFocus(firstKey)
        }
      }, 100)
      return () => clearTimeout(timer)
    }
  }, [profiles, pinDialogOpen, addDialogOpen])

  const handleProfileClick = async (profile: ProfileItem) => {
    if (profile.has_pin) {
      setSelectedProfileForPin(profile)
      setPinDialogOpen(true)
    } else {
      try {
        await selectMutation.mutateAsync({ path: { id: profile.id } })
        selectProfile(profile)
        navigate({ to: '/' })
      } catch (err) {
        console.error('Failed to select profile', err)
      }
    }
  }

  const handlePinSuccess = (profile: ProfileItem) => {
    setPinDialogOpen(false)
    selectProfile(profile)
    navigate({ to: '/' })
  }

  const handleCreated = (profile: ProfileItem) => {
    setAddDialogOpen(false)
    refetch()
    handleProfileClick(profile)
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6 text-white">
      <div className="mb-10 flex flex-col items-center gap-2 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-foreground">
          <PawPrintIcon className="h-6 w-6" />
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight">Who&apos;s watching?</h1>
        <p className="text-sm text-zinc-400">Select a profile to continue.</p>
      </div>

      <FocusContext.Provider value={gridFocusKey}>
        <div ref={gridRef} className="flex flex-col items-center gap-8 max-w-4xl">
          <div className="flex flex-wrap items-center justify-center gap-6">
            {profiles?.map((p) => (
              <ProfileCard
                key={p.id}
                profile={p}
                onSelect={() => handleProfileClick(p)}
              />
            ))}

            {/* Add Profile Card */}
            <AddProfileCard onOpen={() => setAddDialogOpen(true)} />
          </div>

          <SignOutButton onSignOut={() => void logout()} />
        </div>
      </FocusContext.Provider>

      <ProfilePinDialog
        open={pinDialogOpen}
        profile={selectedProfileForPin}
        onClose={() => setPinDialogOpen(false)}
        onSuccess={handlePinSuccess}
      />

      <AddProfileDialog
        open={addDialogOpen}
        onClose={() => setAddDialogOpen(false)}
        onCreated={handleCreated}
      />
    </div>
  )
}

function ProfileCard({
  profile,
  onSelect,
}: {
  profile: ProfileItem
  onSelect: () => void
}) {
  const focusKey = `PROFILE_CARD_${profile.id}`
  const { ref, focused } = useFocusable({
    focusKey,
    onEnterPress: onSelect,
  })

  return (
    <div
      ref={ref}
      tabIndex={0}
      onClick={onSelect}
      className={cn(
        'group flex flex-col items-center gap-3 p-4 rounded-2xl transition-all cursor-pointer outline-none! focus:outline-none',
        focused ? 'scale-110 shadow-2xl' : 'hover:scale-105 opacity-80 hover:opacity-100'
      )}
    >
      <div
        className={cn(
          'relative flex h-28 w-28 items-center justify-center rounded-2xl bg-muted text-foreground text-3xl font-bold shadow-lg transition-all border border-white/10',
          focused && 'ring-4 ring-white ring-offset-4 ring-offset-zinc-950 scale-105'
        )}
      >
        {profile.name ? profile.name[0].toUpperCase() : 'P'}

        {profile.has_pin && (
          <div className="absolute -bottom-1.5 -right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-zinc-900 border border-white/20 text-white shadow-md">
            <Lock className="h-3.5 w-3.5" />
          </div>
        )}
      </div>

      <span
        className={cn(
          'text-base font-semibold transition-colors',
          focused ? 'text-white font-bold' : 'text-zinc-300'
        )}
      >
        {profile.name}
      </span>
    </div>
  )
}

function AddProfileCard({ onOpen }: { onOpen: () => void }) {
  const { ref, focused } = useFocusable({
    focusKey: 'PROFILE_CARD_ADD',
    onEnterPress: onOpen,
  })

  return (
    <div
      ref={ref}
      tabIndex={0}
      onClick={onOpen}
      className={cn(
        'group flex flex-col items-center gap-3 p-4 rounded-2xl transition-all cursor-pointer outline-none! focus:outline-none',
        focused ? 'scale-110 shadow-2xl' : 'hover:scale-105 opacity-80 hover:opacity-100'
      )}
    >
      <div
        className={cn(
          'flex h-28 w-28 items-center justify-center rounded-2xl border-2 border-dashed border-white/20 bg-muted/40 text-muted-foreground transition-all group-hover:border-white/50 group-hover:text-foreground',
          focused && 'ring-4 ring-white ring-offset-4 ring-offset-zinc-950 border-white text-foreground scale-105 bg-muted/70'
        )}
      >
        <Plus className="h-10 w-10" />
      </div>

      <span
        className={cn(
          'text-base font-semibold transition-colors',
          focused ? 'text-white font-bold' : 'text-zinc-400'
        )}
      >
        Add Profile
      </span>
    </div>
  )
}

function SignOutButton({ onSignOut }: { onSignOut: () => void }) {
  const { ref, focused } = useFocusable({
    focusKey: 'PROFILES_SIGN_OUT',
    onEnterPress: onSignOut,
  })

  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      onClick={onSignOut}
      className={cn(
        'h-11 px-6 gap-2 rounded-full border border-white/10 bg-white/5 text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 cursor-pointer transition-all',
        focused && 'ring-2 ring-white bg-rose-500/30 text-white scale-105'
      )}
    >
      <LogOut className="h-4 w-4" />
      <span>Sign Out</span>
    </Button>
  )
}
