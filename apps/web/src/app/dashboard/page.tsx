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
import { DesignArrow } from '@/components/home/DesignScoreCard'
import { SharePrediction } from '@/components/matches/SharePrediction'
import { TeamCrest } from '@/components/teams/TeamCrest'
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
        <div className="grid gap-4 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
          <section id="upcoming-matches" className="dashboard-panel">
            <h2 className="dashboard-panel-title">{t('upcomingMatches')}</h2>
            {fixtures.length ? (
              <ul className="mt-3 divide-y divide-design-line">
                {fixtures.map(({ id, homeTeam, awayTeam, utcDate }) => (
                  <li key={id}>
                    <Link href={`/matches/${id}`} className="design-link-edge flex min-h-14 items-center justify-between gap-3 px-2 py-3 text-sm hover:bg-design-panel2/70 hover:text-design-accent-text">
                      <span className="min-w-0">
                        <span className="block font-semibold wrap-break-word">{search('fixture', { home: homeTeam.name, away: awayTeam.name })}</span>
                        <time dateTime={utcDate} className="mt-0.5 block font-mono text-xs text-design-mute">
                          {format.dateTime(new Date(utcDate), { dateStyle: 'medium', timeStyle: 'short', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })}
                        </time>
                      </span>
                      <DesignArrow className="design-card-arrow" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-4 text-sm text-design-mute">{t('noFixtures')}</p>}
          </section>
          <section id="recent-predictions" className="dashboard-panel">
            <h2 className="dashboard-panel-title">{t('recentPredictions')}</h2>
            {predictions.length ? (
              <ul className="mt-3 divide-y divide-design-line">
                {predictions.map(({ id, match, prediction, correct }) => (
                  <li key={id} className="grid min-h-14 items-center gap-x-3 gap-y-1.5 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_auto]">
                    <Link href={`/matches/${match.id}`} className="w-fit min-w-0 font-semibold wrap-break-word hover:text-design-accent-text sm:col-start-1 sm:row-start-1">
                      {search('fixture', { home: match.homeTeam.name, away: match.awayTeam.name })}
                    </Link>
                    <span data-correct={correct ?? undefined} className="text-xs text-design-mute sm:col-start-1 sm:row-start-2 xl:col-start-2 xl:row-start-1 data-[correct=true]:text-design-accent-text">
                      {t(predictionLabels[prediction])} · {t(correct === null ? 'pending' : correct ? 'correct' : 'incorrect')}
                    </span>
                    <div className="min-w-0 sm:col-start-2 sm:row-span-2 sm:row-start-1 xl:col-start-3 xl:row-span-1">
                      <SharePrediction matchId={match.id} prediction={prediction} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-4 text-sm text-design-mute">{t('noPredictions')}</p>}
          </section>
        </div>
        <PlatformOverview />
      </Container>
    </div>
  )
}
