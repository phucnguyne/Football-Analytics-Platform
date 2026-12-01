'use client'

import { useLocale, useTranslations } from 'next-intl'
import { accountLoginErrors, safeCallbackPath } from '@/lib/login-link'

import { useState } from 'react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { signIn } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { AuthModeSwitch } from './AuthModeSwitch'

type AuthFeatures = { registration: boolean; recovery: boolean }
type LoginNotice = 'invalid' | 'checkVerificationEmail' | 'verificationSupport'

function loginNotice(error?: string | null): LoginNotice | null {
  if (error === accountLoginErrors.verification) return 'checkVerificationEmail'
  if (error === accountLoginErrors.support) return 'verificationSupport'
  return error === 'CredentialsSignin' ? 'invalid' : null
}

export function LoginForm({ registration, recovery }: AuthFeatures) {
  const t = useTranslations('Login')
  const account = useTranslations('AccountAuth')
  const locale = useLocale()
  const searchParams = useSearchParams()
  const callbackUrl = safeCallbackPath(searchParams.get('callbackUrl'))

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [notice, setNotice] = useState(() => loginNotice(searchParams.get('error')))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setNotice(null)
    setIsLoading(true)

    try {
      const result = await signIn('credentials', {
        email,
        password,
        locale,
        callbackUrl,
        redirect: false,
      })

      if (!result?.ok || result.error || !result.url) {
        setNotice(loginNotice(result?.error) ?? 'invalid')
        return
      }

      const target = new URL(result.url, window.location.origin)
      const isSameOrigin = target.protocol === window.location.protocol &&
        target.origin === window.location.origin
      window.location.assign(isSameOrigin ? target.href : '/')
    } catch {
      setNotice('invalid')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Card className="auth-card">
      <CardHeader className="auth-card-header space-y-0">
        <p className="auth-kicker text-primary">{t('access')}</p>
        <h1 className="broadcast-title auth-card-title">{t('title')}</h1>
        <CardDescription>{t('credentials')}</CardDescription>
      </CardHeader>
      {registration && <AuthModeSwitch current="login" callbackUrl={callbackUrl} />}

      <form onSubmit={handleSubmit}>
        <CardContent className="auth-card-content">
          {searchParams.get('reset') === '1' && <p role="status" className="text-sm">{account('resetSuccess')}</p>}
          {notice && (
            <p role={notice === 'invalid' ? 'alert' : 'status'} className={`rounded-md border px-4 py-3 text-sm ${
              notice === 'invalid' ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-border bg-muted text-foreground'}`}>
              {t(notice)}
            </p>
          )}

          <div className="auth-field">
            <Label htmlFor="email">{t('email')}</Label>
            <Input
              id="email"
              name="username"
              type="email"
              placeholder="you@example.com"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isLoading}
            />
          </div>

          <div className="auth-field">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="password">{t('password')}</Label>
              {recovery && <Link href="/forgot-password" className="text-xs font-semibold text-primary hover:underline">{account('forgot')}</Link>}
            </div>
            <div className="relative">
              <Input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                autoComplete="current-password"
                className="pr-12"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLoading}
              />
              <button type="button" onClick={() => setShowPassword(!showPassword)}
                aria-label={t(showPassword ? 'hidePassword' : 'showPassword')}
                className="absolute inset-y-0 right-0 grid w-12 place-items-center text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring">
                {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
              </button>
            </div>
          </div>

          <Button type="submit" className="auth-submit design-slant" disabled={isLoading}>
            {isLoading ? t('busy') : t('title')}
            <ArrowRight size={17} aria-hidden="true" />
          </Button>
          <p className="auth-privacy">{t('privacy')}</p>
        </CardContent>
      </form>
    </Card>
  )
}

