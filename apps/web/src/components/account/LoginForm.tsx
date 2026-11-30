'use client'

import { useTranslations } from 'next-intl'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { AuthFrame } from '@/components/account/AuthFrame'
import { safeCallbackPath } from '@/lib/login-link'

import { useState } from 'react'
import { signIn } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from '@/components/ui/card'

type AuthFeatures = { registration: boolean; recovery: boolean; legacy: boolean }

function LoginForm({ registration, recovery, legacy }: AuthFeatures) {
  const t = useTranslations('Login')
  const account = useTranslations('AccountAuth')
  const searchParams = useSearchParams()
  const callbackUrl = safeCallbackPath(searchParams.get('callbackUrl'))
  const callbackQuery = new URLSearchParams({ callbackUrl }).toString()
  const errorParam = searchParams.get('error')

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(errorParam === 'CredentialsSignin')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(false)
    setIsLoading(true)

    try {
      const result = await signIn('credentials', {
        email,
        password,
        callbackUrl,
        redirect: false,
      })

      if (!result?.ok || result.error || !result.url) {
        setError(true)
        return
      }

      const target = new URL(result.url, window.location.origin)
      const isSameOrigin = target.protocol === window.location.protocol &&
        target.origin === window.location.origin
      window.location.assign(isSameOrigin ? target.href : '/')
    } catch {
      setError(true)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <AuthFrame>
        <Card className="w-full max-w-md">
          <CardHeader>
            <h1 className="broadcast-title">{t('title')}</h1>
            <CardDescription>{t('credentials')}</CardDescription>
          </CardHeader>

          <form onSubmit={handleSubmit}>
            <CardContent className="space-y-4">
              {searchParams.get('reset') === '1' && <p role="status" className="text-sm">{account('resetSuccess')}</p>}
              {error && (
                <div className="rounded-md bg-destructive/10 border border-destructive/30 px-4 py-3 text-sm text-destructive">
                  {t('invalid')}
                </div>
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
              <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm text-primary">
                {registration && <Link href={`/register?${callbackQuery}`}>{account('register')}</Link>}
                {recovery && <Link href="/forgot-password">{account('forgot')}</Link>}
                {legacy && <Link href={`/register?legacy=1&${callbackQuery}`}>{account('legacy')}</Link>}
              </div>
              <Link href="/" className="text-sm text-muted-foreground hover:text-primary transition-colors">
                ← {t('back')}
              </Link>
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

