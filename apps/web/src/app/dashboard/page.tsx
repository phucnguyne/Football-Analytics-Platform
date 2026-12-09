'use client'

import Link from 'next/link'
import { signOut, useSession } from 'next-auth/react'
import { useQuery } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Container } from '@/components/ui/grid'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { PageHeader } from '@/components/ui/PageHeader'
import { DashboardOverview } from '@/components/dashboard/DashboardOverview'
import { PlatformOverview } from '@/components/dashboard/PlatformOverview'
import { PushSettings } from '@/components/dashboard/PushSettings'
import { SharePrediction } from '@/components/matches/SharePrediction'
import { predictionLabels, type DashboardData } from '@/lib/dashboard'
import { loginLink } from '@/lib/login-link'

export default function DashboardPage() {
  const t = useTranslations('Dashboard')
  const common = useTranslations('Common')
  const nav = useTranslations('Navigation')
  const search = useTranslations('Search')
  const format = useFormatter()
  const { data: session, status } = useSession()
  const userId = session?.user?.id
  const dashboard = useQuery<DashboardData>({
    queryKey: ['dashboard', userId],
    enabled: !!userId,
    queryFn: async ({ signal }) => {
      const res = await fetch('/api/dashboard', { signal })
      if (!res.ok) throw new Error()
      return res.json()
    },
  })

  if (status === 'loading' || (userId && dashboard.isPending)) return <PageSkeleton />

  const title = t('title')
  const adminLink = session?.adminPath && (
    <Button asChild variant="outline"><Link href={session.adminPath} prefetch={false}>{nav('admin')}</Link></Button>
  )
  if (!userId) {
    return (
      <PageHeader title={title} description={t('signInPrompt')}
        actions={<Button asChild><Link href={loginLink('/dashboard')}>{common('signIn')}</Link></Button>} />
    )
  }

  if (dashboard.isError || !dashboard.data) {
    return (
      <>
        <PageHeader title={title} actions={adminLink || undefined} />
        <Container className="space-y-4 py-7">
          <ErrorMessage message={common('error')} onRetry={dashboard.refetch} />
          <PlatformOverview />
        </Container>
      </>
    )
  }

  const { teams, fixtures, predictions, pushPublicKey } = dashboard.data
  return (
    <div className="design-reference bg-design-bg text-design-fg">
      <Container className="space-y-6 py-7">
        <DashboardOverview name={session?.user?.name} teams={teams} fixtures={fixtures} predictions={predictions} actions={
          <>
            {adminLink}
            <Button variant="outline" size="sm" onClick={() => {
              navigator.serviceWorker?.controller?.postMessage({ type: 'close-match-notifications' })
              void signOut({ callbackUrl: '/dashboard' })
            }}>{common('signOut')}</Button>
            <PushSettings key={userId} publicKey={pushPublicKey} compact />
          </>
        } />
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <section id="favorite-teams" className="broadcast-panel space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">{t('favoriteTeams')}</h2>
              <Link href="/teams" className="text-sm text-primary hover:underline">{t('findTeams')}</Link>
            </div>
            {teams.length ? (
              <ul className="flex flex-wrap gap-2">
                {teams.map((team) => (
                  <li key={team.id}><Link href={`/teams/${team.id}`} className="block rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted">{team.name}</Link></li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">{t('noTeams')}</p>}
          </section>
          <section id="upcoming-matches" className="broadcast-panel space-y-3 p-5">
            <h2 className="text-lg font-bold">{t('upcomingMatches')}</h2>
            {fixtures.length ? (
              <ul className="divide-y">
                {fixtures.map(({ id, homeTeam, awayTeam, utcDate }) => (
                  <li key={id}>
                    <Link href={`/matches/${id}`} className="block py-2 text-sm hover:text-primary">
                      <span className="font-semibold">{search('fixture', { home: homeTeam.name, away: awayTeam.name })}</span>
                      <time dateTime={utcDate} className="block text-xs text-muted-foreground">
                        {format.dateTime(new Date(utcDate), { dateStyle: 'medium', timeStyle: 'short', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })}
                      </time>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">{t('noFixtures')}</p>}
          </section>
          <section id="recent-predictions" className="broadcast-panel space-y-3 p-5 lg:col-span-2">
            <h2 className="text-lg font-bold">{t('recentPredictions')}</h2>
            {predictions.length ? (
              <ul className="divide-y">
                {predictions.map(({ id, match, prediction, correct }) => (
                  <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link href={`/matches/${match.id}`} className="font-semibold hover:text-primary">
                      {search('fixture', { home: match.homeTeam.name, away: match.awayTeam.name })}
                    </Link>
                    <span className="text-muted-foreground">
                      {t(predictionLabels[prediction])} · {t(correct === null ? 'pending' : correct ? 'correct' : 'incorrect')}
                    </span>
                    <SharePrediction matchId={match.id} prediction={prediction} />
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">{t('noPredictions')}</p>}
          </section>
        </div>
        <PlatformOverview />
      </Container>
    </div>
  )
}
