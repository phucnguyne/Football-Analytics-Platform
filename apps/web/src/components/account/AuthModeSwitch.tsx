'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { loginLink, safeCallbackPath } from '@/lib/login-link'
import { cn } from '@/lib/utils'

export function AuthModeSwitch({ current, callbackUrl }: {
  current: 'login' | 'register'
  callbackUrl: string
}) {
  const t = useTranslations('AccountAuth')
  const modes = [
    { name: 'login', label: t('login'), href: loginLink(callbackUrl) },
    { name: 'register', label: t('signUp'), href: `/register?callbackUrl=${encodeURIComponent(safeCallbackPath(callbackUrl))}` },
  ] as const

  return (
    <nav aria-label={t('switchMode')} className="grid grid-cols-2 divide-x divide-border border-y border-border">
      {modes.map(({ name, label, href }, index) => (
        <Link key={name} href={href} prefetch={false} aria-current={current === name ? 'page' : undefined}
          onNavigate={(event) => {
            event.preventDefault()
            // Both entry URLs share the same client form switch.
            if (current !== name) window.history.pushState(null, '', href)
          }}
          className={cn('auth-mode-link relative flex items-center justify-center gap-2 px-2 text-center text-xs font-bold tracking-wider uppercase transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring',
            current === name
              ? 'text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-action'
              : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground')}>
          <span aria-hidden="true" className={cn('font-mono', current === name && 'text-primary')}>/0{index + 1}</span>
          {label}
        </Link>
      ))}
    </nav>
  )
}
