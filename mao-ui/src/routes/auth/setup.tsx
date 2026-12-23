import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState, useRef, useEffect } from 'react'
import { PawPrintIcon } from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { PinCodeInput } from '#components/mao/pin-code-input'
import { useSetupServer } from '../../api/generated/hooks/useSetupServer'
import { useAuth } from '../../context/auth'
import { useHeaderContext } from '../../context/header'
import { useFocusable, FocusContext, setFocus } from '../../lib/spatial-navigation'
import { useDocumentTitle } from '#hooks/use-document-title'
import { cn } from 'cn'

export const Route = createFileRoute('/auth/setup')({
  component: SetupPage,
})

function SetupPage() {
  useDocumentTitle('Mao - Setup')
  const navigate = useNavigate()
  const { setType } = useHeaderContext()
  const { login, isSetup, isCheckingSetup, token, activeProfile } = useAuth()
  const setupMutation = useSetupServer()

  useEffect(() => {
    setType('hidden')
    return () => setType('sticky')
  }, [setType])

  useEffect(() => {
    if (isSetup === true) {
      if (token && activeProfile) {
        navigate({ to: '/' })
      } else if (token) {
        navigate({ to: '/profiles' })
      } else {
        navigate({ to: '/auth/login' })
      }
    }
  }, [isSetup, token, activeProfile, navigate])

  const [serverName, setServerName] = useState('Mao Media Server')
  const [adminUsername, setAdminUsername] = useState('admin')
  const [adminPassword, setAdminPassword] = useState('')
  const [adminProfileName, setAdminProfileName] = useState('Owner')
  const [adminPin, setAdminPin] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const serverNameRef = useRef<HTMLInputElement>(null)
  const usernameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const profileNameRef = useRef<HTMLInputElement>(null)
  const pinRef = useRef<HTMLInputElement>(null)
  const submitButtonRef = useRef<HTMLButtonElement>(null)

  const { ref: containerRef, focusKey: containerFocusKey } = useFocusable({
    focusKey: 'SETUP_CONTAINER',
    trackChildren: true,
  })

  const { ref: serverNameFocusRef, focused: serverNameFocused } = useFocusable({
    focusKey: 'SETUP_SERVER_NAME',
    onEnterPress: () => serverNameRef.current?.focus(),
  })

  const { ref: usernameFocusRef, focused: usernameFocused } = useFocusable({
    focusKey: 'SETUP_USERNAME',
    onEnterPress: () => usernameRef.current?.focus(),
  })

  const { ref: passwordFocusRef, focused: passwordFocused } = useFocusable({
    focusKey: 'SETUP_PASSWORD',
    onEnterPress: () => passwordRef.current?.focus(),
  })

  const { ref: profileNameFocusRef, focused: profileNameFocused } = useFocusable({
    focusKey: 'SETUP_PROFILE_NAME',
    onEnterPress: () => profileNameRef.current?.focus(),
  })

  const { ref: pinFocusRef, focused: pinFocused } = useFocusable({
    focusKey: 'SETUP_PIN',
    onEnterPress: () => pinRef.current?.focus(),
  })

  const { ref: submitFocusRef, focused: submitFocused } = useFocusable({
    focusKey: 'SETUP_SUBMIT',
    onEnterPress: () => handleSubmit(),
  })

  useEffect(() => {
    if (isCheckingSetup || isSetup === true) return
    const timer = setTimeout(() => {
      setFocus('SETUP_SERVER_NAME')
    }, 100)
    return () => clearTimeout(timer)
  }, [isCheckingSetup, isSetup])

  if (isCheckingSetup || isSetup === true) {
    return null
  }

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setErrorMsg(null)

    if (!adminUsername.trim() || !adminPassword.trim() || !adminProfileName.trim()) {
      setErrorMsg('Please fill in username, password, and profile name')
      return
    }
    if (adminPin.trim() && adminPin.trim().length !== 4) {
      setErrorMsg('Profile PIN must be exactly 4 digits')
      return
    }

    try {
      const res = await setupMutation.mutateAsync({
        body: {
          server_name: serverName.trim() || 'Mao Media Server',
          admin_username: adminUsername.trim(),
          admin_password: adminPassword,
          admin_profile_name: adminProfileName.trim(),
          admin_pin: adminPin.trim() || undefined,
        },
      })

      await login(res.token, res.user)
      navigate({ to: '/' })
    } catch (err: any) {
      setErrorMsg(err?.data?.error || err.message || 'Setup failed')
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6 text-white">
      <FocusContext.Provider value={containerFocusKey}>
        <div
          ref={containerRef}
          className="w-full max-w-lg rounded-2xl border border-white/10 bg-zinc-900/90 p-8 shadow-2xl backdrop-blur-xl"
        >
          <div className="mb-6 flex flex-col items-center gap-2 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-foreground">
              <PawPrintIcon className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Welcome to Mao</h1>
            <p className="text-sm text-zinc-400">
              Set up your server and administrator account to get started.
            </p>
          </div>

          {errorMsg && (
            <div className="mb-4 rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-sm text-red-400">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                Server Name
              </label>
              <div
                ref={serverNameFocusRef}
                className={cn('rounded-lg transition-all', serverNameFocused && 'ring-2 ring-white')}
              >
                <Input
                  ref={serverNameRef}
                  value={serverName}
                  onChange={(e) => setServerName(e.target.value)}
                  placeholder="Mao Media Server"
                  className="bg-zinc-800/60 border-white/10"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                Admin Username
              </label>
              <div
                ref={usernameFocusRef}
                className={cn('rounded-lg transition-all', usernameFocused && 'ring-2 ring-white')}
              >
                <Input
                  ref={usernameRef}
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="admin"
                  required
                  className="bg-zinc-800/60 border-white/10"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                Admin Password
              </label>
              <div
                ref={passwordFocusRef}
                className={cn('rounded-lg transition-all', passwordFocused && 'ring-2 ring-white')}
              >
                <Input
                  ref={passwordRef}
                  type="password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Create a secure password"
                  required
                  className="bg-zinc-800/60 border-white/10"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                Admin Profile Name
              </label>
              <div
                ref={profileNameFocusRef}
                className={cn('rounded-lg transition-all', profileNameFocused && 'ring-2 ring-white')}
              >
                <Input
                  ref={profileNameRef}
                  value={adminProfileName}
                  onChange={(e) => setAdminProfileName(e.target.value)}
                  placeholder="Owner"
                  required
                  className="bg-zinc-800/60 border-white/10"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                Profile PIN (Optional 4 digits)
              </label>
              <div
                ref={pinFocusRef}
                className={cn('rounded-lg transition-all', pinFocused && 'ring-2 ring-white')}
              >
                <PinCodeInput
                  inputRef={pinRef}
                  value={adminPin}
                  onChange={setAdminPin}
                  onEnter={() => setFocus('SETUP_SUBMIT')}
                  className="bg-zinc-800/60 border-white/10"
                />
              </div>
            </div>

            <Button
              ref={(el) => {
                submitFocusRef.current = el
                submitButtonRef.current = el
              }}
              type="submit"
              disabled={setupMutation.isPending}
              className={cn(
                'mt-2 w-full bg-violet-600 hover:bg-violet-500 text-white font-semibold transition-all cursor-pointer',
                submitFocused && 'ring-2 ring-white bg-violet-500'
              )}
            >
              {setupMutation.isPending ? 'Setting up...' : 'Complete Setup'}
            </Button>
          </form>
        </div>
      </FocusContext.Provider>
    </div>
  )
}
