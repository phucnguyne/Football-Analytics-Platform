import type { Metadata, Viewport } from 'next'
import { cookies } from 'next/headers'
import { NextIntlClientProvider } from 'next-intl'
import { getLocale, getMessages, getTranslations } from 'next-intl/server'
import { Inter, JetBrains_Mono } from 'next/font/google'
import Script from 'next/script'
import '@/styles/app.css'
import { Providers } from './providers'
import { Header } from '@/components/navigation/Header'
import { Footer } from '@/components/navigation/Footer'
import { cn } from '@/lib/utils'
import { appearanceKey, clubAppearanceKey, clubThemeColors, parseTeamTheme } from '@/lib/club-stadiums'
import QueryProvider from '@/providers/query-provider'
import { Toaster } from 'react-hot-toast'

const inter = Inter({
  subsets: ['latin', 'vietnamese'],
  variable: '--font-inter',
  style: ['normal', 'italic'],
})
const mono = JetBrains_Mono({ subsets: ['latin', 'vietnamese'], variable: '--font-jetbrains' })

const title = 'Football Analytics Pro'
const description = 'Follow live football scores, explore match insights, and compare player statistics.'
const socialPreview = {
  url: '/social-preview.jpg',
  width: 1200,
  height: 630,
  alt: 'Football Analytics Pro — live scores, match insights, and player stats',
}
const deploymentHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (deploymentHost ? `https://${deploymentHost}` : 'http://localhost:3000')),
  title,
  description,
  openGraph: { type: 'website', siteName: title, title, description, images: [socialPreview] },
  twitter: { card: 'summary_large_image', title, description, images: [socialPreview] },
}

export const viewport: Viewport = { themeColor: '#eef1f6' }

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const [locale, t, jar, messages] = await Promise.all([getLocale(), getTranslations('Navigation'), cookies(), getMessages()])
  const publicMessages = Object.fromEntries(Object.entries(messages).filter(([namespace]) => namespace !== 'Admin'))
  const initialMode = jar.get(appearanceKey)?.value ?? null
  const savedClub = parseTeamTheme(jar.get(clubAppearanceKey)?.value)
  const initialClub = savedClub ? JSON.stringify(savedClub) : null
  const mode = initialMode === 'dark' ? 'dark' : 'light'

  return (
    <html lang={locale} className={mode} data-club-theme={savedClub ? '' : undefined}
      style={savedClub ? clubThemeColors(savedClub, mode) as React.CSSProperties : undefined} suppressHydrationWarning>
      <body
        className={cn(
          'min-h-screen bg-background font-sans antialiased selection:bg-primary/20 selection:text-primary',
          inter.variable,
          mono.variable,
        )}
      >
        <NextIntlClientProvider messages={publicMessages}>
          <Providers initialMode={initialMode} initialClub={initialClub}>
            <QueryProvider>
              <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:text-foreground">
                {t('skip')}
              </a>
              <div className="flex min-h-dvh flex-col print:block">
                <Header />
                <main id="main-content" data-scroll-root tabIndex={-1} className="min-w-0 flex-1">{children}</main>
                <Footer />
              </div>
            </QueryProvider>
          </Providers>
        </NextIntlClientProvider>
        <Toaster />
        <Script src="/scroll-motion.js" strategy="afterInteractive" />
      </body>
    </html>
  )
}
