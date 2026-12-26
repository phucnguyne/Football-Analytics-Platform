'use client'

import Link from 'next/link'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useFormatter, useTranslations } from 'next-intl'
import { Activity, ArrowLeft, Bell, LayoutDashboard, MessageSquare, RefreshCw, Users } from 'lucide-react'
import { PlatformOverview } from '@/components/dashboard/PlatformOverview'
import { Button } from '@/components/ui/button'
import { Container, Grid } from '@/components/ui/grid'
import { PageHeader } from '@/components/ui/PageHeader'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { adminSections, type AdminOverview, type AdminSection } from '@/lib/admin'
import { cn } from '@/lib/utils'
import { AdminLists } from './AdminLists'
import { useAdminQuery } from './admin-query'

const icons = { overview: LayoutDashboard, users: Users, comments: MessageSquare, operations: Activity }

function Metric({ label, value, detail }: { label: string; value: number; detail?: string }) {
  const format = useFormatter()
  return (
    <div className="h-full min-w-0 border bg-card p-4 sm:p-5">
      <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-2 text-2xl font-bold tabular-nums">{format.number(value)}</dd>
      {detail && <dd className="mt-1 text-xs text-muted-foreground">{detail}</dd>}
    </div>
  )
}

function AdminSummary({ operations }: { operations: boolean }) {
  const t = useTranslations('Admin')
  const common = useTranslations('Common')
  const format = useFormatter()
  const query = useAdminQuery<AdminOverview>(new URLSearchParams({ view: 'overview' }))
  const overview = query.data

  return (
    <>
      <section aria-labelledby="admin-summary-title" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="admin-summary-title" className="text-xl font-bold">{t(operations ? 'serviceStatus' : 'activity')}</h2>
          <Button type="button" variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
            <RefreshCw className="mr-2 size-4" aria-hidden="true" />{t('refresh')}
          </Button>
        </div>
        {query.isError || query.isPaused ? (
          <p role="alert" className="border bg-card p-4 text-sm text-destructive">{t('loadFailed')}</p>
        ) : query.isPending || !overview ? (
          <p role="status" className="border bg-card p-4 text-sm text-muted-foreground">{common('loading')}</p>
        ) : operations ? (
          <div className="space-y-5">
            <section className="flex flex-wrap items-center justify-between gap-4 border bg-card p-5" aria-labelledby="live-feed">
              <div>
                <h3 id="live-feed" className="flex items-center gap-2 font-semibold"><Activity className="size-4 text-primary" aria-hidden="true" />{t('liveFeed')}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{t('liveCheckedAt')}</p>
              </div>
              {overview.liveCheckedAt ? (
                <time dateTime={overview.liveCheckedAt} className="text-sm font-semibold tabular-nums">
                  {format.dateTime(new Date(overview.liveCheckedAt), { dateStyle: 'medium', timeStyle: 'medium' })}
                </time>
              ) : <span className="text-sm text-muted-foreground">{t('liveUnavailable')}</span>}
            </section>
            <section className="space-y-3" aria-labelledby="push-overview">
              <h3 id="push-overview" className="flex items-center gap-2 font-semibold"><Bell className="size-4 text-primary" aria-hidden="true" />{t('webPush')}</h3>
              <Grid cols={3} gap="sm" role="presentation">
                <dl><Metric label={t('pushSubscriptions')} value={overview.pushSubscriptions} /></dl>
                <dl><Metric label={t('pushPending')} value={overview.pushPending} detail={t('pushWindow')} /></dl>
                <dl><Metric label={t('pushRetried')} value={overview.pushWithRetries} detail={t('pushWindow')} /></dl>
              </Grid>
            </section>
          </div>
        ) : (
          <Grid cols={4} gap="sm" role="presentation">
            <dl><Metric label={t('totalAccounts')} value={overview.accounts} /></dl>
            <dl><Metric label={t('verifiedAccounts')} value={overview.verifiedAccounts} /></dl>
            <dl><Metric label={t('activeSessions')} value={overview.activeSessions} /></dl>
            <dl><Metric label={t('totalComments')} value={overview.comments} /></dl>
          </Grid>
        )}
      </section>
      {!operations && <PlatformOverview />}
    </>
  )
}

export function AdminDashboard({ section, verifiedUntil }: { section: AdminSection; verifiedUntil: number }) {
  const t = useTranslations('Admin')
  const nav = useTranslations('Navigation')
  const common = useTranslations('Common')
  const { data: session, status } = useSession()
  const router = useRouter()
  useEffect(() => {
    const timer = setTimeout(() => router.refresh(), Math.max(0, verifiedUntil - Date.now()))
    return () => clearTimeout(timer)
  }, [router, verifiedUntil])

  if (status === 'loading') return <PageSkeleton />
  if (session?.user.role !== 'ADMIN') {
    return <PageHeader title={common('notFound')} description={common('notFoundDescription')} actions={
      <Button asChild><Link href="/">{common('backHome')}</Link></Button>
    } />
  }

  return (
    <>
      <PageHeader title={t('title')} description={t('description')} actions={
        <Button variant="outline" asChild>
          <Link href="/dashboard"><ArrowLeft className="mr-2 size-4" aria-hidden="true" />{nav('dashboard')}</Link>
        </Button>
      } />
      <div className="border-b bg-card/80">
        <Container size="2xl">
          <nav className="grid grid-cols-2 gap-x-2 sm:flex sm:flex-wrap sm:gap-x-5" aria-label={t('title')}>
            {adminSections.map((item) => {
              const Icon = icons[item]
              const active = section === item
              return (
                <Link key={item} href={item === 'overview' ? '/admin' : `/admin?view=${item}`} prefetch={false}
                  aria-current={active ? 'page' : undefined}
                  className={cn('flex min-h-12 items-center gap-2 border-b-2 px-2 text-sm font-semibold hover:text-primary focus-visible:outline-ring',
                    active ? 'border-primary text-primary' : 'border-transparent text-muted-foreground')}>
                  <Icon className="size-4 shrink-0" aria-hidden="true" />{t(item)}
                </Link>
              )
            })}
          </nav>
        </Container>
      </div>
      <Container size="2xl" className="space-y-8 py-7 sm:py-9">
        {section === 'users' || section === 'comments' ? (
          <AdminLists key={section} view={section} viewerId={session.user.id} />
        ) : <AdminSummary operations={section === 'operations'} />}
      </Container>
    </>
  )
}
