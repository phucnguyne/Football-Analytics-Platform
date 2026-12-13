'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { TeamCrest } from '@/components/teams/TeamCrest'
import type { DashboardData } from '@/lib/dashboard'

export function DashboardOverview({ name, teams, fixtureCount, predictions, profileAction, actions }: {
  name?: string | null
  teams: DashboardData['teams']
  fixtureCount: number
  predictions: DashboardData['predictions']
  profileAction: ReactNode
  actions: ReactNode
}) {
  const t = useTranslations('Dashboard')
  const format = useFormatter()
  const decided = predictions.filter(({ correct }) => correct !== null)
  const accuracy = decided.length
    ? format.number(decided.filter(({ correct }) => correct).length / decided.length, { style: 'percent', maximumFractionDigits: 0 })
    : '—'
  const visibleTeams = teams.slice(0, 3)
  const remainingTeams = teams.length - visibleTeams.length
  const totals = [
    { label: 'favoriteTeams', value: teams.length, href: '#favorite-teams' },
    { label: 'upcomingMatches', value: fixtureCount, href: '#upcoming-matches' },
    { label: 'recentPredictions', value: predictions.length, href: '#recent-predictions' },
  ] as const

  return (
    <div data-no-reveal className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <header className="dashboard-summary border border-design-line p-5 text-design-fg sm:p-8">
        <h1 className="broadcast-title max-w-[14ch]">{t('title')}</h1>
        <ul className="mt-7 grid grid-cols-3 divide-x divide-design-line border-t border-design-line pt-3 sm:mt-9 sm:pt-4">
          {totals.map(({ label, value, href }) => (
            <li key={label} className="min-w-0 first:-ml-1">
              <Link href={href} className="block rounded-sm px-1 py-2 transition-colors hover:bg-design-panel2/60 focus-visible:outline-2 focus-visible:outline-ring sm:px-3">
                <span className="block font-mono text-2xl leading-none font-bold text-design-accent-text tabular-nums sm:text-4xl">
                  {format.number(value)}
                </span>
                <span className="mt-2 block font-mono text-[10px] font-semibold tracking-wide text-design-mute uppercase sm:text-xs">{t(label)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </header>
      <div className="grid content-start gap-3">
        <section aria-label={t('member')} className="dashboard-member relative isolate overflow-hidden p-5 text-action-foreground sm:p-6">
          <div className="broadcast-label flex items-center justify-between gap-4">
            <span>FA PRO</span>
            <span>{t('member')}</span>
          </div>
          <h2 className="mt-5 text-2xl font-black wrap-break-word italic sm:text-4xl">{name || t('member')}</h2>
          <div className="mt-3">{profileAction}</div>
          <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
            <dl aria-label={t('recentPredictions')} className="flex gap-4 font-mono tabular-nums">
              <div>
                <dt className="text-[10px] font-semibold uppercase">{t('accuracy')}</dt>
                <dd className="text-xl font-bold">{accuracy}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase">{t('decidedPredictions')}</dt>
                <dd className="text-xl font-bold">{format.number(decided.length)}</dd>
              </div>
            </dl>
            {visibleTeams.length > 0 && (
              <ul aria-label={t('favoriteTeams')} className="isolate flex -space-x-1">
                {visibleTeams.map((team) => (
                  <li key={team.id}>
                    <Link href={`/teams/${team.id}`} aria-label={team.name} title={team.name}
                      className="relative grid size-9 place-items-center rounded-full border-2 border-action bg-white outline-offset-1 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-action-foreground">
                      <TeamCrest team={team} size={23} />
                    </Link>
                  </li>
                ))}
                {remainingTeams > 0 && (
                  <li>
                    <Link href="#favorite-teams" aria-label={t('moreFavoriteTeams', { count: remainingTeams })}
                      className="relative grid h-9 min-w-9 place-items-center rounded-full border-2 border-action bg-[#141e2d] px-1 font-mono text-xs font-bold text-white outline-offset-1 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-action-foreground">
                      +{format.number(remainingTeams)}
                    </Link>
                  </li>
                )}
              </ul>
            )}
          </div>
        </section>
        <div className="flex flex-wrap items-start gap-2">{actions}</div>
      </div>
    </div>
  )
}
