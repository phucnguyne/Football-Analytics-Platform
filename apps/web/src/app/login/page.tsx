'use client'

import { useTranslations } from 'next-intl'
import { PageSkeleton } from '@/components/ui/Skeleton'

import { useState } from 'react'
import { signIn } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import stadium from '@/assets/brand/broadcast-stadium.webp'
import stands from '@/assets/brand/broadcast-stands.webp'
import { BrandLink } from '@/components/navigation/BrandLink'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from '@/components/ui/card'

function LoginForm() {
  const t = useTranslations('Login')
  const searchParams = useSearchParams()
  const callbackUrl = searchParams.get('callbackUrl') ?? '/'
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
    <div className="grid min-h-[min(48rem,calc(100svh_-_var(--site-header-height)))] lg:grid-cols-[1.2fr_1fr]">
      <div data-no-reveal className="relative isolate hidden items-end overflow-hidden bg-[#183247] p-10 text-white lg:flex xl:p-14 dark:bg-[#060a13]">
        <Image src={stadium} alt="" fill sizes="55vw" className="-z-20 object-cover object-[70%_50%] brightness-110 dark:hidden" />
        <Image src={stands} alt="" fill sizes="55vw" className="-z-20 hidden object-cover dark:block" />
        <div className="login-stadium-shade pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
        <BrandLink fullName />
      </div>
      <div className="grid place-items-center bg-background px-4 py-9 sm:px-8 lg:py-12">

        <Card className="w-full max-w-md">
          <CardHeader>
            <h1 className="broadcast-title">{t('title')}</h1>
            <CardDescription>{t('credentials')}</CardDescription>
          </CardHeader>

          <form onSubmit={handleSubmit}>
            <CardContent className="space-y-4">
              {error && (
                <div className="rounded-md bg-destructive/10 border border-destructive/30 px-4 py-3 text-sm text-destructive">
                  {t('invalid')}
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="email">{t('email')}</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  autoComplete="email"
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
              <Link href="/" className="text-sm text-muted-foreground hover:text-primary transition-colors">
                ← {t('back')}
              </Link>
            </CardFooter>
          </form>
        </Card>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="login" />}>
      <LoginForm />
    </Suspense>
  )
}

