'use client'

import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { signIn } from 'next-auth/react'
import Link from 'next/link'
import { safeCallbackPath, loginLink } from '@/lib/login-link'
import { AuthFrame } from './AuthFrame'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type Mode = 'register' | 'forgot-password' | 'verify-email' | 'reset-password'
const accountErrors = ['invalidEmail', 'invalidLink', 'invalidPassword', 'invalidCredentials', 'rateLimited', 'unavailable'] as const
type AccountError = typeof accountErrors[number]
const subscribeToHash = (callback: () => void) => {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}
const readHash = () => window.location.hash
const serverHash = () => ''

export function AccountForm({ mode, enabled, legacyEnabled = false }: {
  mode: Mode; enabled: boolean; legacyEnabled?: boolean
}) {
  const t = useTranslations('AccountAuth')
  const locale = useLocale()
  const params = useSearchParams()
  const hash = new URLSearchParams(useSyncExternalStore(subscribeToHash, readHash, serverHash).slice(1))
  const redeem = mode === 'verify-email' || mode === 'reset-password'
  const legacy = (mode === 'register' && params.get('legacy') === '1') ||
    (mode === 'verify-email' && hash.get('legacy') === '1')
  const token = hash.get('token')
  const callbackUrl = safeCallbackPath(params.get('callbackUrl'))
  const available = legacy ? legacyEnabled : enabled
  const [busy, setBusy] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState<AccountError | null>(null)
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [signInPath, setSignInPath] = useState<string | null>(null)

  const heading = legacy ? (redeem ? 'legacyVerify' : 'legacy') :
    { register: 'register', 'forgot-password': 'forgot', 'verify-email': 'verify', 'reset-password': 'reset' }[mode] as
      'register' | 'forgot' | 'verify' | 'reset'
  const visibleError = !available ? 'unavailable' : error ?? (redeem && !token ? 'invalidLink' : null)
  const resend = mode === 'reset-password' ? '/forgot-password' : legacy ? '/register?legacy=1' : '/register'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setAccepted(false)
    setBusy(true)
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(redeem ? { token, password, legacy } : { email, locale, callbackUrl, legacy }),
      })
      const result = await response.json()
      if (!response.ok) {
        setError(accountErrors.find((key) => key === result.error) ?? 'unavailable')
        return
      }
      if (!redeem) {
        setAccepted(true)
        return
      }

      setPassword('')
      const target = safeCallbackPath(result.callbackPath)
      if (mode === 'reset-password') {
        window.location.replace('/login?reset=1')
        return
      }
      setSignInPath(loginLink(target))
      const session = await signIn('credentials', { email: result.email, password, callbackUrl: target, redirect: false })
      if (session?.ok && !session.error) window.location.replace(target)
    } catch {
      setError('unavailable')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthFrame>
      <Card className="w-full max-w-md">
        <CardHeader>
          <h1 className="broadcast-title">{t(heading)}</h1>
          <CardDescription>{t(redeem ? legacy ? 'currentHint' : 'passwordHint' : 'emailHint')}</CardDescription>
        </CardHeader>
        <form onSubmit={submit}>
          <CardContent className="space-y-4">
            {signInPath ? <p role="status" className="text-sm">{t('confirmed')}</p> : (
              <>
                {visibleError && <p role="alert" className="text-sm text-destructive">{t(visibleError)}</p>}
                {accepted && <p role="status" className="text-sm">{t('accepted')}</p>}
                {available && (!redeem || token) && (
                  <div className="space-y-2">
                    {redeem ? (
                      <>
                        <Label htmlFor="account-password">{t(legacy ? 'currentPassword' : 'password')}</Label>
                        <Input id="account-password" name="password" type="password" required disabled={busy} value={password}
                          onChange={(event) => setPassword(event.target.value)} maxLength={256}
                          autoComplete={legacy ? 'current-password' : 'new-password'} />
                      </>
                    ) : (
                      <>
                        <Label htmlFor="account-email">{t('email')}</Label>
                        <Input id="account-email" name="email" type="email" autoComplete="email" required disabled={busy}
                          maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
                      </>
                    )}
                    <Button type="submit" className="mt-2 w-full" disabled={busy}>
                      {t(busy ? 'busy' : redeem ? 'confirm' : accepted ? 'resend' : 'send')}
                    </Button>
                  </div>
                )}
              </>
            )}
          </CardContent>
          <CardFooter className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-primary">
            <Link href={signInPath ?? loginLink(callbackUrl)}>{t('login')}</Link>
            {redeem && !signInPath && <Link href={resend}>{t('newLink')}</Link>}
          </CardFooter>
        </form>
      </Card>
    </AuthFrame>
  )
}
