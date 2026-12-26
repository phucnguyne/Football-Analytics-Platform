import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { NextIntlClientProvider } from 'next-intl'
import { getMessages } from 'next-intl/server'
import { AdminDashboard } from '@/components/admin/AdminDashboard'
import { AdminMfaPrompt } from '@/components/admin/AdminMfaPrompt'
import { getCurrentSession } from '@/lib/auth'
import { getAdminMfaSession } from '@/lib/admin-mfa'
import { adminSections, type AdminSection } from '@/lib/admin'

export const metadata: Metadata = { robots: { index: false, follow: false } }

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const session = await getCurrentSession()
  if (session?.user.role !== 'ADMIN') notFound()

  const [{ view }, { Admin, Common, Navigation, PlatformOverview, Sources }, mfa] = await Promise.all([
    searchParams, getMessages(), getAdminMfaSession(session.sessionId, session.user.id),
  ])
  const section: AdminSection = adminSections.find((item) => item === view) ?? 'overview'
  const verifiedUntil = mfa?.verifiedUntil

  return (
    <NextIntlClientProvider messages={{ Admin, Common, Navigation, PlatformOverview, Sources }}>
      {verifiedUntil
        ? <AdminDashboard section={section} verifiedUntil={verifiedUntil} />
        : <AdminMfaPrompt enrolled={!!mfa} />}
    </NextIntlClientProvider>
  )
}
