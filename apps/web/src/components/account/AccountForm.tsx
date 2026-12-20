'use client'

import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { signIn } from 'next-auth/react'
import Link from 'next/link'
import { hasValidNewPasswordLength, newPasswordLength } from '@/lib/account/password-length'
import { safeCallbackPath, loginLink } from '@/lib/login-link'
import { AuthFrame } from './AuthFrame'
import { AuthModeSwitch } from './AuthModeSwitch'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type Mode = 'register' | 'forgot-password' | 'verify-email' | 'reset-password'
type AccountFormProps = { mode: Mode; enabled: boolean; legacyEnabled?: boolean }
const accountErrors = ['invalidEmail', 'invalidLink', 'invalidCode', 'invalidPasswordLength', 'invalidPassword', 'invalidCredentials', 'rateLimited', 'unavailable'] as const
type AccountError = typeof accountErrors[number]
const subscribeToHash = (callback: () => void) => {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}
const readHash = () => window.location.hash
const serverHash = () => ''

export function AccountForm(props: AccountFormProps) {
  return (
    <AuthFrame>
      <AccountFormCard {...props} />
    </AuthFrame>
  )
}

export function AccountFormCard({ mode, enabled, legacyEnabled = false }: AccountFormProps) {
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
  const [code, setCode] = useState('')
  const [signInPath, setSignInPath] = useState<string | null>(null)

  const recovery = mode === 'forgot-password' || mode === 'reset-password'
  const confirming = redeem || (accepted && !legacy)
  const codeFlow = confirming && !token && !legacy
  const showModeSwitch = mode === 'register' && enabled && !legacy && !confirming
  const heading = legacy ? (confirming ? 'legacyVerify' : 'legacy') :
    confirming ? (recovery ? 'reset' : 'verify') : (recovery ? 'forgot' : 'register')
  const hint = confirming ? (legacy ? 'currentHint' : codeFlow ? 'codeHint' : 'passwordHint')
    : legacy ? 'emailHint' : recovery ? 'requestCodeHint' : 'registerCodeHint'
  const visibleError = !available ? 'unavailable' : error ?? (confirming && legacy && !token ? 'invalidLink' : null)
  const requestMode = recovery ? 'forgot-password' : 'register'

  async function send(confirm: boolean) {
    if (confirm && !legacy && !hasValidNewPasswordLength(password)) {
      setError('invalidPasswordLength')
      return
    }
    setError(null)
    setBusy(true)
    try {
      const endpoint = confirm ? (recovery ? 'reset-password' : 'verify-email') : requestMode
      const body = confirm ? (token ? { token, password, legacy } : { email, code, password })
        : { email, locale, callbackUrl, legacy }
      const response = await fetch(`/api/auth/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!response.ok) {
        setError(accountErrors.find((key) => key === result.error) ?? 'unavailable')
        return
      }
      if (!confirm) {
        setAccepted(true)
        return
      }

      setPassword('')
      const target = safeCallbackPath(result.callbackPath)
      if (recovery) {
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

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void send(confirming)
  }

  return (
    <Card className="auth-card">
      <CardHeader className="auth-card-header space-y-0">
        <h1 className="broadcast-title auth-card-title">{t(heading)}</h1>
        <CardDescription>{t(hint, newPasswordLength)}</CardDescription>
      </CardHeader>
      {showModeSwitch && <AuthModeSwitch current="register" callbackUrl={callbackUrl} />}
      <form onSubmit={submit}>
        <CardContent className="auth-card-content">
          {signInPath ? <p role="status" className="text-sm">{t('confirmed')}</p> : (
            <>
              {visibleError && <p role="alert" className="text-sm text-destructive">{t(visibleError, newPasswordLength)}</p>}
              {accepted && <p role="status" className="text-sm">{t('accepted')}</p>}
              {available && (!confirming || token || codeFlow) && (
                <>
                  {(!confirming || codeFlow) && (
                    <div className="auth-field">
                      <Label htmlFor="account-email">{t('email')}</Label>
                      <Input id="account-email" name="email" type="email" autoComplete="email" required disabled={busy}
                        placeholder="you@example.com" maxLength={254} value={email}
                        onChange={(event) => setEmail(event.target.value)} />
                    </div>
                  )}
                  {codeFlow && (
                    <div className="auth-field">
                      <Label htmlFor="account-code">{t('code')}</Label>
                      <Input id="account-code" name="code" inputMode="numeric" autoComplete="one-time-code"
                        required pattern="[0-9]{6}" maxLength={6} disabled={busy} value={code}
                        onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, ''))} />
                    </div>
                  )}
                  {confirming && (
                    <div className="auth-field">
                      <Label htmlFor="account-password">{t(legacy ? 'currentPassword' : 'password')}</Label>
                      <Input id="account-password" name="password" type="password" required disabled={busy} value={password}
                        onChange={(event) => setPassword(event.target.value)} maxLength={256}
                        autoComplete={legacy ? 'current-password' : 'new-password'} />
                    </div>
                  )}
                  <Button type="submit" className="auth-submit design-slant" disabled={busy}>
                    {t(busy ? 'busy' : confirming ? 'confirm' : legacy ? (accepted ? 'resend' : 'send') : 'sendCode')}
                    <ArrowRight size={17} aria-hidden="true" />
                  </Button>
                </>
              )}
            </>
          )}
        </CardContent>
        {!showModeSwitch && (
          <CardFooter className="auth-card-footer flex flex-wrap gap-x-4 gap-y-2 text-sm text-primary">
            <Link href={signInPath ?? loginLink(callbackUrl)}>{t('login')}</Link>
            {codeFlow && !signInPath && available && (
              <button type="button" className="hover:underline disabled:opacity-50" disabled={busy || !email.trim()}
                onClick={() => void send(false)}>{t('resendCode')}</button>
            )}
            {confirming && !codeFlow && !signInPath && (
              <Link href={`/${requestMode}${legacy ? '?legacy=1' : ''}`}>{t(legacy ? 'newLink' : 'resendCode')}</Link>
            )}
          </CardFooter>
        )}
      </form>
    </Card>
  )
}
