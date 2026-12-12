'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useMutation } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DesignArrow } from '@/components/home/DesignScoreCard'
import { TeamCrest } from '@/components/teams/TeamCrest'
import type { DashboardData, DashboardFixturesPage, DashboardTeamFixtures } from '@/lib/dashboard'

const emptyClub: DashboardTeamFixtures = { fixtures: [], nextFixtureCursor: null, fixtureCount: 0 }

export function DashboardFixtures({ teams, fixturesByTeam }: {
  teams: DashboardData['teams']
  fixturesByTeam: DashboardData['fixturesByTeam']
}) {
  const t = useTranslations('Dashboard')

  return (
    <section id="upcoming-matches" className="dashboard-panel">
      <h2 className="dashboard-panel-title">{t('upcomingMatches')}</h2>
      {teams.length ? (
        <div className="mt-4 grid items-start gap-3 lg:grid-cols-2">
          {teams.map((team) => {
            const page = fixturesByTeam?.[team.id] ?? emptyClub
            const headingId = `upcoming-team-${team.id}`
            return (
              <article key={team.id} aria-labelledby={headingId} className="min-w-0 rounded-md border border-design-line bg-design-panel2/55 p-3 sm:p-4">
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id={headingId} className="min-w-0 font-bold">
                    <Link href={`/teams/${team.id}`} className="inline-flex items-center gap-2 hover:underline">
                      <TeamCrest team={team} size={28} />{team.name}
                    </Link>
                  </h3>
                  <span className="text-xs text-design-mute">{t('fixtureCount', { count: page.fixtureCount })}</span>
                </header>
                <FixtureList key={page.nextFixtureCursor ?? 'complete'} firstPage={page} team={team} />
              </article>
            )
          })}
        </div>
      ) : <p className="mt-4 text-sm text-design-mute">{t('noFixtures')}</p>}
    </section>
  )
}

function FixtureList({ firstPage, team }: { firstPage: DashboardFixturesPage; team: DashboardData['teams'][number] }) {
  const t = useTranslations('Dashboard')
  const common = useTranslations('Common')
  const search = useTranslations('Search')
  const format = useFormatter()
  const [loaded, setLoaded] = useState<DashboardFixturesPage | null>(null)
  const load = useMutation({
    mutationFn: async (cursor: string) => {
      const params = new URLSearchParams({ after: cursor, team: String(team.id) })
      const response = await fetch(`/api/dashboard?${params}`)
      if (!response.ok) throw new Error('Fixtures could not be loaded')
      return response.json() as Promise<DashboardFixturesPage>
    },
    onSuccess: (page) => setLoaded((previous) => ({
      fixtures: [...(previous?.fixtures ?? []), ...page.fixtures], nextFixtureCursor: page.nextFixtureCursor,
    })),
  })
  const cursor = loaded ? loaded.nextFixtureCursor : firstPage.nextFixtureCursor
  const fixtures = [...new Map([...firstPage.fixtures, ...(loaded?.fixtures ?? [])].map((fixture) => [fixture.id, fixture])).values()]
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  return (
    <>
      {fixtures.length ? (
        <ul className="mt-3 divide-y divide-design-line">
          {fixtures.map(({ id, homeTeam, awayTeam, utcDate }) => (
            <li key={id}>
              <Link href={`/matches/${id}`} className="design-link-edge flex min-h-14 items-center justify-between gap-3 px-2 py-3 text-sm hover:bg-design-panel2/70 hover:text-design-accent-text">
                <span className="min-w-0">
                  <span className="block font-semibold wrap-break-word">{search('fixture', { home: homeTeam.name, away: awayTeam.name })}</span>
                  <time dateTime={utcDate} className="mt-0.5 block font-mono text-xs text-design-mute">
                    {format.dateTime(new Date(utcDate), { dateStyle: 'medium', timeStyle: 'short', timeZone })}
                  </time>
                </span>
                <DesignArrow className="design-card-arrow" />
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="mt-4 text-sm text-design-mute">{t('noTeamFixtures', { name: team.name })}</p>}
      {load.isError && <p role="alert" className="mt-3 text-sm text-destructive">{common('error')}</p>}
      {cursor && <Button variant="outline" className="mt-4" disabled={load.isPending} onClick={() => load.mutate(cursor)}>
        {load.isPending ? common('loading') : t('moreFixtures')}
      </Button>}
    </>
  )
}
