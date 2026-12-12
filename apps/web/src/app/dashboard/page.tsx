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
import { DashboardFixtures } from '@/components/dashboard/DashboardFixtures'
import { PlatformOverview } from '@/components/dashboard/PlatformOverview'
import { ProfileEditor } from '@/components/dashboard/ProfileEditor'
import { PredictionHistory } from '@/components/dashboard/PredictionHistory'
import { PushSettings } from '@/components/dashboard/PushSettings'
import { DesignArrow } from '@/components/home/DesignScoreCard'
import { TeamCrest } from '@/components/teams/TeamCrest'
import type { DashboardData } from '@/lib/dashboard'
import { loginLink } from '@/lib/login-link'

export default function DashboardPage() {
  const t = useTranslations('Dashboard')
  const common = useTranslations('Common')
  const nav = useTranslations('Navigation')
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

  const { teams, fixtureCount, fixturesByTeam, predictions, pushPublicKey, profile, stars } = dashboard.data
  return (
    <div className="design-reference bg-design-bg text-design-fg">
      <Container className="space-y-6 py-7">
        <DashboardOverview name={profile.displayName} teams={teams} fixtureCount={fixtureCount} predictions={predictions}
          profileAction={<ProfileEditor userId={userId} profile={profile} />} actions={
          <>
            {adminLink}
            <Button variant="outline" size="sm" onClick={() => {
              navigator.serviceWorker?.controller?.postMessage({ type: 'close-match-notifications' })
              void signOut({ callbackUrl: '/dashboard' })
            }}>{common('signOut')}</Button>
            <PushSettings key={userId} publicKey={pushPublicKey} compact />
          </>
        } />
        <PredictionHistory predictions={predictions} stars={stars} />
        <section id="favorite-teams" className="dashboard-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="dashboard-panel-title">{t('favoriteTeams')}</h2>
            <Link href="/teams" className="inline-flex items-center gap-1 text-sm font-semibold text-design-accent-text hover:underline">
              {t('findTeams')}<DesignArrow className="size-4" />
            </Link>
          </div>
          {teams.length ? (
            <ul data-reveal-grid className="dashboard-clubs">
              {teams.map((team) => (
                <li key={team.id} className="min-w-0">
                  <Link href={`/teams/${team.id}`}
                    aria-label={team.standing ? t('rankedTeam', { name: team.name, position: team.standing.position, league: team.standing.league }) : team.name}
                    className="design-link-edge flex h-full min-h-24 items-center gap-3 px-3 py-4 transition-colors hover:bg-design-panel2/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring xl:gap-4">
                    {team.standing && (
                      <span aria-hidden="true" className="dashboard-club-rank shrink-0 tabular-nums">
                        {format.number(team.standing.position, { minimumIntegerDigits: 2, useGrouping: false })}
                      </span>
                    )}
                    <TeamCrest team={team} size={42} />
                    <div className="min-w-0">
                      <span className="block text-lg leading-tight font-black wrap-break-word uppercase italic xl:text-2xl">
                        {team.shortName || team.name}
                      </span>
                      {team.standing && <span className="mt-1 block text-xs text-design-mute">{team.standing.league}</span>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="mt-4 text-sm text-design-mute">{t('noTeams')}</p>}
        </section>
        <DashboardFixtures key={userId} teams={teams} fixturesByTeam={fixturesByTeam} />
        <PlatformOverview />
      </Container>
    </div>
  )
}
