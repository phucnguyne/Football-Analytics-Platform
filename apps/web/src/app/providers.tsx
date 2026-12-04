'use client'

import { SessionProvider } from 'next-auth/react'
import { ThemeProvider } from '@/providers/ThemeProvider'
import { appearanceKey } from '@/lib/club-stadiums'

export function Providers({ children, initialMode, initialClub }: {
  children: React.ReactNode
  initialMode: string | null
  initialClub: string | null
}) {
  return (
    <ThemeProvider defaultTheme="system" storageKey={appearanceKey} initialMode={initialMode} initialClub={initialClub}>
      <SessionProvider>{children}</SessionProvider>
    </ThemeProvider>
  )
}
