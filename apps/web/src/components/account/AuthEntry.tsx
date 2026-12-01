'use client'

import { usePathname } from 'next/navigation'
import { AccountFormCard } from './AccountForm'
import { AuthFrame } from './AuthFrame'
import { LoginForm } from './LoginForm'

export function AuthEntry({ registration, recovery, legacy }: {
  registration: boolean
  recovery: boolean
  legacy: boolean
}) {
  const pathname = usePathname()

  return (
    <AuthFrame>
      {pathname === '/register' ? (
        <AccountFormCard mode="register" enabled={registration} legacyEnabled={legacy} />
      ) : (
        <LoginForm registration={registration} recovery={recovery} />
      )}
    </AuthFrame>
  )
}
