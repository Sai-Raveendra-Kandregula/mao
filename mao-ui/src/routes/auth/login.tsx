import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState, useRef, useEffect } from 'react'
import { PawPrintIcon } from 'lucide-react'
import { Button } from '#components/ui/button'
import { Input } from '#components/ui/input'
import { useLogin } from '../../api/generated/hooks/useLogin'
import { useAuth } from '../../context/auth'
import { useHeaderContext } from '../../context/header'
import { useFocusable, FocusContext, setFocus } from '../../lib/spatial-navigation'
import { useDocumentTitle } from '#hooks/use-document-title'
import { cn } from 'cn'

export const Route = createFileRoute('/auth/login')({
  component: LoginPage,
})

function LoginPage() {
  useDocumentTitle('Mao - Login')
  const navigate = useNavigate()
  const { setType } = useHeaderContext()
  const { login, isSetup } = useAuth()
  const loginMutation = useLogin()

  useEffect(() => {
    setType('hidden')
    return () => setType('sticky')
  }, [setType])

  useEffect(() => {
    if (isSetup === false) {
      navigate({ to: '/auth/setup' })
    }
  }, [isSetup, navigate])

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const usernameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const submitButtonRef = useRef<HTMLButtonElement>(null)

  const { ref: containerRef, focusKey: containerFocusKey } = useFocusable({
    focusKey: 'LOGIN_CONTAINER',
    trackChildren: true,
  })

  const { ref: usernameFocusRef, focused: usernameFocused } = useFocusable({
    focusKey: 'LOGIN_USERNAME',
    onEnterPress: () => {
      if (document.activeElement === usernameRef.current) {
        if (password) {
          void handleSubmit()
        } else {
          void setFocus('LOGIN_PASSWORD')
          passwordRef.current?.focus()
        }
        return
      }
      usernameRef.current?.focus()
    },
  })

  const { ref: passwordFocusRef, focused: passwordFocused } = useFocusable({
    focusKey: 'LOGIN_PASSWORD',
    onEnterPress: () => {
      if (document.activeElement === passwordRef.current) {
        void handleSubmit()
        return
      }
      passwordRef.current?.focus()
    },
  })

  const { ref: submitFocusRef, focused: submitFocused } = useFocusable({
    focusKey: 'LOGIN_SUBMIT',
    onEnterPress: () => handleSubmit(),
  })

  useEffect(() => {
    const timer = setTimeout(() => {
      setFocus('LOGIN_USERNAME')
    }, 100)
    return () => clearTimeout(timer)
  }, [])

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setErrorMsg(null)

    if (!username.trim() || !password) {
      setErrorMsg('Please enter both username and password')
      return
    }

    try {
      const res = await loginMutation.mutateAsync({
        body: {
          username: username.trim(),
          password,
        },
      })

      await login(res.token, res.user)
      navigate({ to: '/profiles' })
    } catch (err: any) {
      setErrorMsg(err?.data?.error || err.message || 'Invalid username or password')
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6 text-white">
      <FocusContext.Provider value={containerFocusKey}>
        <div
          ref={containerRef}
          className="w-full max-w-md rounded-2xl border border-white/10 bg-zinc-900/90 p-8 shadow-2xl backdrop-blur-xl"
        >
          <div className="mb-6 flex flex-col items-center gap-2 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-foreground">
              <PawPrintIcon className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Sign In</h1>
            <p className="text-sm text-zinc-400">Sign in to your Mao Media Server account.</p>
          </div>

          {errorMsg && (
            <div className="mb-4 rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-sm text-red-400">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                Username
              </label>
              <div
                ref={usernameFocusRef}
                className={cn('rounded-lg transition-all', usernameFocused && 'ring-2 ring-white')}
              >
                <Input
                  ref={usernameRef}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      e.stopPropagation()
                      if (password) {
                        void handleSubmit()
                      } else {
                        void setFocus('LOGIN_PASSWORD')
                        passwordRef.current?.focus()
                      }
                    }
                  }}
                  placeholder="Enter your username"
                  autoComplete="username"
                  required
                  className="bg-zinc-800/60 border-white/10"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                Password
              </label>
              <div
                ref={passwordFocusRef}
                className={cn('rounded-lg transition-all', passwordFocused && 'ring-2 ring-white')}
              >
                <Input
                  ref={passwordRef}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      e.stopPropagation()
                      void handleSubmit()
                    }
                  }}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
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
              disabled={loginMutation.isPending}
              className={cn(
                'mt-2 w-full bg-violet-600 hover:bg-violet-500 text-white font-semibold transition-all cursor-pointer',
                submitFocused && 'ring-2 ring-white bg-violet-500'
              )}
            >
              {loginMutation.isPending ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
        </div>
      </FocusContext.Provider>
    </div>
  )
}
