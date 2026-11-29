'use client'

import { useFormatter, useNow, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { MatchCard } from '@/components/matches/MatchCard'
import { CompetitionSelector } from '@/components/seasons/CompetitionSelector'
import { SeasonSelector } from '@/components/seasons/SeasonSelector'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Container } from '@/components/ui/grid'
import { CardGridSkeleton } from '@/components/ui/Skeleton'
import { useMatches } from '@/hooks/useMatches'
import { defaultCompetition, getCompetition, parseSeasonIdentifier } from '@/lib/competition-seasons'
import { getMatchdays, getUpcomingFixtures } from '@/lib/match-schedule'
import { cn } from '@/lib/utils'
import type { Match } from '@/types/TypesBarrel'

const views = {
  matchdays: '/matches',
  upcoming: '/matches/upcoming',
} as const

type ScheduleView = keyof typeof views

function scheduleHref(view: ScheduleView, competition: string, seasonId: string) {
  const params = new URLSearchParams()
  if (competition !== defaultCompetition.code) params.set('competition', competition)
  if (seasonId) params.set('seasonId', seasonId)
  const query = params.toString()
  return query ? `${views[view]}?${query}` : views[view]
}

function groupByKickoffDate(matches: Match[], formatDate: (date: Date) => string) {
  const groups = new Map<string, Match[]>()
  for (const match of matches) {
    const label = formatDate(new Date(match.utcDate))
    const group = groups.get(label)
    if (group) group.push(match)
    else groups.set(label, [match])
  }
  return Array.from(groups, ([label, fixtures]) => ({ key: label, label, matches: fixtures }))
}

export function MatchSchedule({ view }: { view: ScheduleView }) {
  const t = useTranslations('Match')
  const format = useFormatter()
  const now = useNow({ updateInterval: 60_000 })
  const router = useRouter()
  const params = useSearchParams()
  const selected = getCompetition(params.get('competition')) ?? defaultCompetition
  const season = parseSeasonIdentifier(params.get('seasonId'))
  const seasonId = season === undefined ? '' : String(season)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const upcoming = view === 'upcoming'
  const { data, isPending, isPlaceholderData, isError, refetch } = useMatches(selected.code, seasonId)
  const isLoading = isPending || isPlaceholderData
  const matches = isLoading ? [] : data ?? []
  const groups = upcoming
    ? groupByKickoffDate(getUpcomingFixtures(matches, now.getTime()), (date) => format.dateTime(date, { dateStyle: 'full', timeZone }))
    : getMatchdays(matches, now.getTime()).map(({ day, matches }) => ({
      key: day,
      label: day === 0 ? t('unnumbered') : t('matchday', { day }),
      matches,
    }))

  return (
    <Container size="2xl" className="py-7 sm:py-9">
      <div className="mb-4 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t(upcoming ? 'upcoming' : 'schedule')}</h1>
          <p className="mt-2 text-sm text-muted-foreground sm:text-base">
            {t(upcoming ? 'upcomingSchedule' : 'seasonSchedule', { competition: `${selected.flag} ${selected.name}` })}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <CompetitionSelector
            className="sm:w-56"
            value={selected.code}
            onChange={(code) => router.replace(scheduleHref(view, code, ''), { scroll: false })}
          />
          <SeasonSelector competition={selected.code} value={seasonId}
            onChange={(value) => router.replace(scheduleHref(view, selected.code, value), { scroll: false })} />
        </div>
      </div>

      <nav aria-label={t('scheduleViews')} className="mb-6 flex gap-5 border-b">
        {(['matchdays', 'upcoming'] as const).map((item) => (
          <Link key={item} href={scheduleHref(item, selected.code, seasonId)} aria-current={view === item ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-11 items-center border-b-2 border-transparent px-1 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
              item === view && 'border-primary text-foreground',
            )}>
            {t(item === 'upcoming' ? 'upcomingTab' : 'matchdaysTab')}
          </Link>
        ))}
      </nav>

      {isLoading && <CardGridSkeleton />}
      {isError && <ErrorMessage onRetry={refetch} />}
      {!isLoading && !isError && groups.length === 0 && (
        <p className="rounded-lg border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          {t(upcoming ? 'noUpcoming' : 'noMatches')}
        </p>
      )}

      <div className="space-y-8">
        {groups.map(({ key, label, matches }) => (
          <section key={key}>
            <div className="mb-3 flex items-center gap-4">
              <h2 className="text-xl font-semibold tracking-tight">{label}</h2>
              <div className="h-px flex-1 bg-border" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {matches.map((match) => <MatchCard key={match.id} match={match} />)}
            </div>
          </section>
        ))}
      </div>
    </Container>
  )
}
