'use client'

import { useLocale, useTranslations } from 'next-intl'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { AuthFrame } from '@/components/account/AuthFrame'
import { accountLoginErrors, safeCallbackPath } from '@/lib/login-link'

import { useState } from 'react'
import { signIn } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import { AuthModeSwitch } from './AuthModeSwitch'

type AuthFeatures = { registration: boolean; recovery: boolean }
type LoginNotice = 'invalid' | 'checkVerificationEmail' | 'verificationSupport'

function loginNotice(error?: string | null): LoginNotice | null {
  if (error === accountLoginErrors.verification) return 'checkVerificationEmail'
  if (error === accountLoginErrors.support) return 'verificationSupport'
  return error === 'CredentialsSignin' ? 'invalid' : null
}

function LoginForm({ registration, recovery }: AuthFeatures) {
  const t = useTranslations('Login')
  const account = useTranslations('AccountAuth')
  const locale = useLocale()
  const searchParams = useSearchParams()
  const callbackUrl = safeCallbackPath(searchParams.get('callbackUrl'))

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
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
    <AuthFrame>
        <Card className="w-full max-w-md">
          <CardHeader>
            <h1 className={registration ? 'sr-only' : 'broadcast-title'}>{t('title')}</h1>
            {registration && <AuthModeSwitch current="login" callbackUrl={callbackUrl} />}
          </CardHeader>

          <form onSubmit={handleSubmit}>
            <CardContent className="space-y-4">
              {searchParams.get('reset') === '1' && <p role="status" className="text-sm">{account('resetSuccess')}</p>}
              {notice && (
                <p role={notice === 'invalid' ? 'alert' : 'status'} className={`rounded-md border px-4 py-3 text-sm ${
                  notice === 'invalid' ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-border bg-muted text-foreground'}`}>
                  {t(notice)}
                </p>
              )}

              <div className="space-y-2">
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

              <div className="space-y-2">
                <Label htmlFor="password">{t('password')}</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isLoading}
                />
              </div>
            </CardContent>

            <CardFooter className="flex flex-col gap-3">
              <Button type="submit" className="w-full" disabled={isLoading}>
                {isLoading ? t('busy') : t('title')}
              </Button>
              {recovery && <Link href="/forgot-password" className="text-sm text-primary hover:underline">{account('forgot')}</Link>}
            </CardFooter>
          </form>
        </Card>
    </AuthFrame>
  )
}

export function LoginFormPage(features: AuthFeatures) {
  return (
    <Suspense fallback={<PageSkeleton variant="login" />}>
      <LoginForm {...features} />
    </Suspense>
  )
}

