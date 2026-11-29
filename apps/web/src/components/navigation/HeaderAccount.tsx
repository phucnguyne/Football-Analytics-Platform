'use client'

import Link from 'next/link'
import { useSession } from 'next-auth/react'
import { UserRound } from 'lucide-react'
import { useTranslations } from 'next-intl'

export function HeaderAccount() {
  const { status } = useSession()
  const t = useTranslations('Common')
  const nav = useTranslations('Navigation')
  const signedIn = status === 'authenticated'

  return (
    <Link href={signedIn ? '/dashboard' : '/login'} aria-label={signedIn ? nav('dashboard') : t('signIn')}
      className="hidden h-9 items-center gap-2 rounded-sm border bg-card px-2.5 text-xs font-semibold whitespace-nowrap hover:border-primary/50 md:inline-flex xl:px-3">
      <UserRound className="size-4" aria-hidden="true" />
      <span className="hidden xl:inline">{signedIn ? nav('dashboard') : t('signIn')}</span>
    </Link>
  )
}
