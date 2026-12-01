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
    <nav aria-label={t('switchMode')} className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted/70 p-1">
      {modes.map(({ name, label, href }) => (
        <Link key={name} href={href} aria-current={current === name ? 'page' : undefined}
          className={cn('rounded-md px-3 py-2 text-center text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            current === name ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:bg-card/65 hover:text-foreground')}>
          {label}
        </Link>
      ))}
    </nav>
  )
}
