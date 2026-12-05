'use client'

import { SessionProvider } from 'next-auth/react'
import { ThemeProvider } from '@/providers/ThemeProvider'
import { appearanceKey } from '@/lib/appearance'

export function Providers({ children, initialMode }: {
  children: React.ReactNode
  initialMode: string | null
}) {
  return (
    <ThemeProvider defaultTheme="system" storageKey={appearanceKey} initialMode={initialMode}>
      <SessionProvider>{children}</SessionProvider>
    </ThemeProvider>
  )
}
