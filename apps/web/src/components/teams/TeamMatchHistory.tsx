'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { useFormatter, useNow, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/ui/Badge'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { cn } from '@/lib/utils'
import type { TeamHistoryMatch } from '@/types/football-data'

const liveStatuses = ['IN_PLAY', 'PAUSED']
const scheduledStatuses = ['SCHEDULED', 'TIMED']
const step = { upcoming: 4, results: 10 }
const filterClass = 'h-10 min-w-0 rounded-md border bg-background px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring'

export function TeamMatchHistory({ teamId, matches }: { teamId: number; matches: TeamHistoryMatch[] }) {
  const t = useTranslations('Team')
  const common = useTranslations('Common')
  const [seasonChoice, setSeason] = useState<string>()
  const [competitionChoice, setCompetition] = useState('all')
  const seasons = new Map<number, NonNullable<TeamHistoryMatch['season']>>()
  for (const { season } of matches) {
    if (!season) continue
    const existing = seasons.get(season.year)
    seasons.set(season.year, {
      ...season,
      endDate: existing && existing.endDate > season.endDate ? existing.endDate : season.endDate,
      isCurrent: season.isCurrent || (existing?.isCurrent ?? false),
    })
  }
  const years = [...seasons.keys()].sort((a, b) => b - a)
  const current = years.find((year) => seasons.get(year)?.isCurrent) ?? years[0]
  const season = seasonChoice ?? (current == null ? 'all' : String(current))
  const inSeason = season === 'all' ? matches : matches.filter((match) => String(match.season?.year) === season)
  const competitions = [...new Map(inSeason.flatMap(({ competition }) => competition?.name ? [[String(competition.id), competition.name] as const] : []))]
    .sort((a, b) => a[1].localeCompare(b[1]))
  const canFilterCompetition = competitions.length > 1 || (competitions.length === 1 && inSeason.some(({ competition }) => !competition?.name))
  const competition = canFilterCompetition && competitions.some(([id]) => id === competitionChoice) ? competitionChoice : 'all'
  const visible = competition === 'all' ? inSeason : inSeason.filter((match) => String(match.competition?.id) === competition)

  return (
    <section id="team-match-history" aria-labelledby="team-match-history-title" className="scroll-mt-24 space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4">
        <h2 id="team-match-history-title" className="text-2xl font-black tracking-tight sm:text-3xl">{t('results')}</h2>
        {(years.length > 0 || canFilterCompetition) && (
          <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:gap-3">
            {!!years.length && <label className="grid min-w-0 flex-1 gap-1.5 text-xs font-semibold text-muted-foreground sm:flex-none">
              {common('season')}
              <select className={filterClass} value={season} onChange={(event) => setSeason(event.target.value)}>
                {years.map((year) => {
                  const endYear = Number(seasons.get(year)?.endDate.slice(0, 4))
                  return <option key={year} value={year}>{endYear > year ? `${year}/${String(endYear).slice(-2)}` : year}</option>
                })}
                <option value="all">{t('historyAllSeasons')}</option>
              </select>
            </label>}
            {canFilterCompetition && <label className="grid min-w-0 flex-1 gap-1.5 text-xs font-semibold text-muted-foreground sm:flex-none">
              {t('historyCompetition')}
              <select className={filterClass} value={competition} onChange={(event) => setCompetition(event.target.value)}>
                <option value="all">{t('historyAllCompetitions')}</option>
                {competitions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>}
          </div>
        )}
      </header>
      {visible.length ? <HistoryLists key={`${season}:${competition}`} matches={visible} teamId={teamId} />
        : <p className="rounded-lg border bg-card px-4 py-6 text-sm text-muted-foreground">{t('noMatches')}</p>}
    </section>
  )
}

function HistoryLists({ matches, teamId }: { matches: TeamHistoryMatch[]; teamId: number }) {
  const t = useTranslations('Team')
  const format = useFormatter()
  const now = useNow({ updateInterval: 60_000 }).getTime()
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [limits, setLimits] = useState(step)
  const [mobileChoice, setMobileChoice] = useState<'upcoming' | 'results'>()
  const chronologically = (a: TeamHistoryMatch, b: TeamHistoryMatch) => a.utcDate.localeCompare(b.utcDate) || a.id - b.id
  const ascending = [...matches].sort(chronologically)
  const live = ascending.filter(({ status }) => liveStatuses.includes(status))
  const fixtures = ascending.filter(({ status, utcDate }) => scheduledStatuses.includes(status) && Date.parse(utcDate) >= now)
  const results = ascending.filter(({ status }) => status === 'FINISHED').reverse()
  const mobileView = mobileChoice ?? (results.length ? 'results' : 'upcoming')
  const pending = ascending.filter(({ status, utcDate }) => status !== 'FINISHED' && !liveStatuses.includes(status)
    && (!scheduledStatuses.includes(status) || Date.parse(utcDate) < now)).reverse()
  const months = new Map<string, TeamHistoryMatch[]>()
  for (const match of results.slice(0, limits.results)) {
    const month = format.dateTime(new Date(match.utcDate), { month: 'long', year: 'numeric', timeZone })
    const rows = months.get(month)
    if (rows) rows.push(match)
    else months.set(month, [match])
  }

  function more(key: keyof typeof step) {
    setLimits((previous) => ({ ...previous, [key]: previous[key] + step[key] }))
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
      <div role="group" aria-label={t('results')} className="grid grid-cols-2 gap-2 lg:hidden">
        <Button type="button" variant={mobileView === 'results' ? 'default' : 'outline'} aria-controls="team-results"
          aria-pressed={mobileView === 'results'} onClick={() => setMobileChoice('results')}>{t('historyResults')}</Button>
        <Button type="button" variant={mobileView === 'upcoming' ? 'default' : 'outline'} aria-controls="team-fixtures"
          aria-pressed={mobileView === 'upcoming'} onClick={() => setMobileChoice('upcoming')}>{t('historyUpcoming')}</Button>
      </div>
      <div id="team-fixtures" className={cn('space-y-4', mobileView === 'results' && 'hidden lg:block')}>
        <section aria-labelledby="team-upcoming-title" className="min-w-0 overflow-hidden rounded-xl border bg-card">
          <h3 id="team-upcoming-title" className="sr-only border-b bg-muted/40 px-4 py-3 text-base font-bold lg:not-sr-only">{t('historyUpcoming')}</h3>
          {live.length + fixtures.length > 0 ? <ul className="divide-y">
            {[...live, ...fixtures.slice(0, limits.upcoming)].map((match) => <HistoryRow key={match.id} match={match} teamId={teamId} timeZone={timeZone} />)}
          </ul> : <p className="p-4 text-sm text-muted-foreground">{t('historyNoUpcoming')}</p>}
          {fixtures.length > limits.upcoming && <div className="border-t p-3">
            <Button size="sm" variant="outline" onClick={() => more('upcoming')}>{t('historyMoreUpcoming')}</Button>
          </div>}
        </section>
        {!!pending.length && <details className="min-w-0 overflow-hidden rounded-xl border bg-card">
          <summary className="cursor-pointer px-4 py-3 font-semibold">{t('historyPending', { count: pending.length })}</summary>
          <ul className="divide-y border-t">
            {pending.map((match) => <HistoryRow key={match.id} match={match} teamId={teamId} timeZone={timeZone} />)}
          </ul>
        </details>}
      </div>
      <section id="team-results" aria-labelledby="team-results-title" className={cn('min-w-0 overflow-hidden rounded-xl border bg-card',
        mobileView === 'upcoming' && 'hidden lg:block')}>
        <h3 id="team-results-title" className="sr-only border-b bg-muted/40 px-4 py-3 text-base font-bold lg:not-sr-only">{t('historyResults')}</h3>
        {results.length ? Array.from(months, ([month, rows]) => (
          <div key={month}>
            <h4 className="border-b bg-muted/25 px-4 py-2 text-xs font-semibold capitalize text-muted-foreground">{month}</h4>
            <ul className="divide-y">
              {rows.map((match) => <HistoryRow key={match.id} match={match} teamId={teamId} timeZone={timeZone} />)}
            </ul>
          </div>
        )) : <p className="p-4 text-sm text-muted-foreground">{t('historyNoResults')}</p>}
        {results.length > limits.results && <div className="border-t p-3">
          <Button size="sm" variant="outline" onClick={() => more('results')}>{t('historyMoreResults')}</Button>
        </div>}
      </section>
    </div>
  )
}

function HistoryRow({ match, teamId, timeZone }: { match: TeamHistoryMatch; teamId: number; timeZone: string }) {
  const t = useTranslations('Match')
  const team = useTranslations('Team')
  const format = useFormatter()
  const atHome = match.homeTeam.id === teamId
  const club = atHome ? match.homeTeam : match.awayTeam
  const opponent = atHome ? match.awayTeam : match.homeTeam
  const date = new Date(match.utcDate)
  const finished = match.status === 'FINISHED'
  const live = liveStatuses.includes(match.status)
  const scheduled = scheduledStatuses.includes(match.status)
  const { home, away } = match.score?.fullTime ?? {}
  const scored = atHome ? home : away
  const conceded = atHome ? away : home
  const hasScore = scored != null && conceded != null && (finished || live)
  const winner = match.score?.winner
  let outcome: 'win' | 'loss' | 'draw' | null = null
  if (finished && hasScore) {
    if (winner === 'DRAW' || (!winner && scored === conceded)) outcome = 'draw'
    else {
      const won = winner ? (winner === 'HOME_TEAM') === atHome : scored > conceded
      outcome = won ? 'win' : 'loss'
    }
  }
  const { home: homePen, away: awayPen } = match.score?.penalties ?? {}
  const shootout = finished && homePen != null && awayPen != null

  return (
    <li>
      <Link href={`/matches/${match.id}`} className="grid grid-cols-[4.25rem_minmax(0,1fr)_auto] items-center gap-2.5 px-3 py-3 hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-4">
        <time dateTime={match.utcDate} className="grid gap-0.5 text-xs text-muted-foreground">
          <span className="font-medium">{format.dateTime(date, { day: 'numeric', month: 'short', timeZone })}</span>
          {scheduled && <span className="font-mono tabular-nums">{format.dateTime(date, { hour: 'numeric', minute: '2-digit', timeZone })}</span>}
        </time>
        <div className="flex min-w-0 items-center gap-2.5">
          <TeamCrest team={opponent} size={28} />
          <div className="min-w-0">
            <span className="block truncate text-sm font-bold" title={opponent.name}>{opponent.shortName || opponent.name}</span>
            <span className="block wrap-break-word text-xs leading-snug text-muted-foreground">
              {[team(atHome ? 'historyHome' : 'historyAway'), match.competition?.name, match.matchday && t('matchday', { day: match.matchday })].filter(Boolean).join(' · ')}
            </span>
          </div>
        </div>
        <div className="flex items-center justify-end gap-1.5">
          <div className="grid justify-items-end gap-1">
            {hasScore && <span className="whitespace-nowrap font-mono text-base font-bold tabular-nums"
              aria-label={`${club.name} ${scored}–${conceded} ${opponent.name}`} title={`${club.name} ${scored}–${conceded} ${opponent.name}`}>{scored}–{conceded}</span>}
            {shootout && <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{t('historyPenalties', { club: atHome ? homePen : awayPen, opponent: atHome ? awayPen : homePen })}</span>}
            {outcome ? <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold',
              outcome === 'win' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : outcome === 'loss' ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300' : 'bg-muted text-muted-foreground')}>{t(outcome)}</span>
              : !scheduled && <StatusBadge status={match.status} />}
          </div>
          <ChevronRight aria-hidden="true" className="size-3.5 text-muted-foreground sm:size-4" />
        </div>
      </Link>
    </li>
  )
}
