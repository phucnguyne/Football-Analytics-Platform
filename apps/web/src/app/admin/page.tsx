import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { NextIntlClientProvider } from 'next-intl'
import { getMessages } from 'next-intl/server'
import { AdminDashboard } from '@/components/admin/AdminDashboard'
import { getCurrentUser } from '@/lib/auth'
import { adminSections, type AdminSection } from '@/lib/admin'

export const metadata: Metadata = { robots: { index: false, follow: false } }

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await getCurrentUser()
  if (user?.role !== 'ADMIN') notFound()

  const [{ view }, { Admin, Common, Navigation, PlatformOverview, Sources }] = await Promise.all([searchParams, getMessages()])
  const section: AdminSection = adminSections.find((item) => item === view) ?? 'overview'

  return (
    <NextIntlClientProvider messages={{ Admin, Common, Navigation, PlatformOverview, Sources }}>
      <AdminDashboard section={section} />
    </NextIntlClientProvider>
  )
}
