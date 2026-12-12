'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { clubPresentation } from '@/components/teams/club-presentation'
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
  const scored = predictions.filter(({ correct }) => correct !== null)
  const accuracy = scored.length
    ? format.number(scored.filter(({ correct }) => correct).length / scored.length, { style: 'percent', maximumFractionDigits: 0 })
    : '—'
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
                <dt className="text-[10px] font-semibold uppercase">{t('scoredPredictions')}</dt>
                <dd className="text-xl font-bold">{format.number(scored.length)}</dd>
              </div>
            </dl>
            <div className="flex -space-x-1.5" aria-hidden="true">
              {teams.slice(0, 3).map((team) => (
                <span key={team.id} title={team.name} className="grid size-8 place-items-center rounded-full border-2 border-action bg-[#141e2d] font-mono text-[9px] font-bold text-white">
                  {clubPresentation(team.name).code}
                </span>
              ))}
            </div>
          </div>
        </section>
        <div className="flex flex-wrap items-start gap-2">{actions}</div>
      </div>
    </div>
  )
}
