'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, Shield } from 'lucide-react'
import { useFormatter, useNow, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Skeleton } from '@/components/ui/Skeleton'
import { useMatches } from '@/hooks/useMatches'
import { useStandings } from '@/hooks/useStandings'
import type { Match, Team } from '@/types/TypesBarrel'

const competition = 'PL'
const panelClass = 'min-w-0 rounded-lg border bg-card text-card-foreground'
const panelHeader = 'border-b px-4 py-4 sm:px-5'

function TeamLabel({ team }: { team: Team }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {team.crest ? (
        <Image src={team.crest} alt="" width={20} height={20} className="size-5 shrink-0 object-contain" unoptimized />
      ) : (
        <Shield className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
      <span title={team.name} className="truncate">{team.shortName || team.name}</span>
    </span>
  )
}

function PreviewLoading() {
  const t = useTranslations('Common')
  return (
    <div role="status" className="space-y-4 px-4 py-5 sm:px-5">
      <span className="sr-only">{t('loading')}</span>
      {[0, 1, 2, 3].map((row) => <Skeleton key={row} className="h-8" />)}
    </div>
  )
}

function PanelLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <div className="mt-auto border-t px-4 py-1 sm:px-5">
      <Link href={href} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary hover:underline">
        {children}<ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </div>
  )
}

function MatchRows({ matches, showResult }: { matches: Match[]; showResult: boolean }) {
  const format = useFormatter()
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  return (
    <ul className="divide-y">
      {matches.map((match) => {
        const kickoff = new Date(match.utcDate)
        return (
          <li key={match.id}>
            <Link href={`/matches/${match.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/45 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5">
              <div className="grid min-w-0 gap-y-1.5 text-sm font-medium sm:flex sm:flex-wrap sm:items-center sm:gap-x-3">
                <TeamLabel team={match.homeTeam} />
                <span aria-hidden="true" className="hidden text-muted-foreground sm:inline">–</span>
                <TeamLabel team={match.awayTeam} />
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <div className="text-sm font-semibold">
                  {showResult ? `${match.homeGoals ?? '–'} : ${match.awayGoals ?? '–'}` : format.dateTime(kickoff, { timeStyle: 'short', timeZone })}
                </div>
                <time dateTime={match.utcDate} className="text-xs text-muted-foreground">
                  {format.dateTime(kickoff, { month: 'short', day: 'numeric', timeZone })}
                </time>
              </div>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

function StandingsPreview() {
  const t = useTranslations('Home')
  const columns = useTranslations('Export')
  const format = useFormatter()
  const { data, isPending, isError, refetch } = useStandings(competition)

  return (
    <section aria-labelledby="home-standings" className={`${panelClass} flex flex-col`}>
      <div className={panelHeader}>
        <h2 id="home-standings" className="text-lg font-semibold tracking-tight">{t('standings')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('competition')}</p>
      </div>
      {isPending && <PreviewLoading />}
      {isError && <ErrorMessage className="m-4 text-sm" onRetry={() => { void refetch() }} />}
      {data?.length === 0 && <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">{t('noStandings')}</p>}
      {data && data.length > 0 && (
        <table className="w-full table-fixed text-sm">
          <thead className="border-b bg-muted/45 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-11 py-3 text-center" aria-label={columns('position')}>#</th>
              <th scope="col" className="text-left">{columns('club')}</th>
              <th scope="col" className="w-16 px-1 text-center">{columns('played')}</th>
              <th scope="col" className="w-14 px-1 text-center">{columns('points')}</th>
            </tr>
          </thead>
          <tbody className="divide-y tabular-nums">
            {data.slice(0, 5).map((row) => (
              <tr key={row.team.id}>
                <td className="text-center text-muted-foreground">{format.number(row.position)}</td>
                <th scope="row" className="py-3 text-left font-medium">
                  <Link href={`/teams/${row.team.id}`} title={row.team.name} className="block hover:text-primary">
                    <TeamLabel team={row.team} />
                  </Link>
                </th>
                <td className="text-center text-muted-foreground">{format.number(row.playedGames)}</td>
                <td className="text-center font-semibold text-primary">{format.number(row.points)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <PanelLink href="/standings">{t('allStandings')}</PanelLink>
    </section>
  )
}

function RecentGoals({ results }: { results: Match[] }) {
  const t = useTranslations('Home')
  const format = useFormatter()
  const scored = results.flatMap((match) => match.homeGoals != null && match.awayGoals != null
    ? [{ match, goals: match.homeGoals + match.awayGoals }]
    : []).slice(0, 5)
  if (!scored.length) return null

  const scale = Math.max(1, ...scored.map(({ goals }) => goals))

  return (
    <section aria-labelledby="home-goals" className={panelClass}>
      <div className={panelHeader}>
        <h2 id="home-goals" className="text-lg font-semibold tracking-tight">{t('goals')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('goalsDescription', { count: scored.length })}</p>
      </div>
      <ul className="divide-y px-4 py-1 sm:px-5">
        {scored.map(({ match, goals }) => {
          const label = `${match.homeTeam.shortName || match.homeTeam.name} – ${match.awayTeam.shortName || match.awayTeam.name}`
          return (
            <li key={match.id} className="grid min-h-10 grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_2ch] items-center gap-3 text-sm sm:grid-cols-[14rem_minmax(0,1fr)_2ch] sm:gap-5">
              <Link href={`/matches/${match.id}`} title={label} className="truncate font-medium hover:text-primary hover:underline">{label}</Link>
              <div className="h-2 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
                <div className="h-full rounded-sm bg-primary" style={{ width: `${goals / scale * 100}%` }} />
              </div>
              <span className="text-right font-semibold tabular-nums">{format.number(goals)}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function HomeAnalytics() {
  const t = useTranslations('Home')
  const [view, setView] = useState<'upcoming' | 'results'>('upcoming')
  const now = useNow({ updateInterval: 60_000 })
  const { data, isPending, isError, refetch } = useMatches(competition, '')
  const dated = (data ?? []).filter(({ utcDate }) => Number.isFinite(Date.parse(utcDate)))
  const upcoming = dated.filter((match) => (match.status === 'SCHEDULED' || match.status === 'TIMED') && Date.parse(match.utcDate) >= now.getTime())
    .sort((a, b) => Date.parse(a.utcDate) - Date.parse(b.utcDate))
  const results = dated.filter(({ status }) => status === 'FINISHED')
    .sort((a, b) => Date.parse(b.utcDate) - Date.parse(a.utcDate))
  const visible = (view === 'upcoming' ? upcoming : results).slice(0, 4)

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-5">
        <section aria-labelledby="home-matches" className={`${panelClass} flex flex-col`}>
          <div className={panelHeader}>
            <h2 id="home-matches" className="text-lg font-semibold tracking-tight">{t('matches')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t('competition')}</p>
          </div>
          <div role="group" aria-label={t('matchView')} className="flex flex-wrap gap-1 border-b px-4 py-2 sm:px-5">
            {(['upcoming', 'results'] as const).map((option) => (
              <Button key={option} type="button" size="sm" variant="ghost" aria-pressed={view === option}
                className="px-3 text-muted-foreground aria-pressed:bg-primary/10 aria-pressed:text-primary"
                onClick={() => setView(option)}>
                {t(option)}
              </Button>
            ))}
          </div>
          {isPending && <PreviewLoading />}
          {isError && <ErrorMessage className="m-4 text-sm" onRetry={() => { void refetch() }} />}
          {!isPending && !isError && (visible.length ? (
            <MatchRows matches={visible} showResult={view === 'results'} />
          ) : (
            <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">{t(view === 'upcoming' ? 'noUpcoming' : 'noResults')}</p>
          ))}
          <PanelLink href="/matches">{t('schedule')}</PanelLink>
        </section>
        <StandingsPreview />
      </div>
      <RecentGoals results={results} />
    </>
  )
}
