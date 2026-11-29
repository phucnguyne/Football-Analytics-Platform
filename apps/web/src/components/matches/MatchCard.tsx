'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { memo } from 'react'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import { StatusBadge } from '@/components/ui/Badge'
import { cn } from '@/lib/utils'
import type { Match } from '@/types/TypesBarrel'

export const MatchCard = memo(function MatchCard({ match }: { match: Match }) {
  const t = useTranslations('Match')
  const format = useFormatter()
  const date = new Date(match.utcDate)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const live = match.status === 'IN_PLAY' || match.status === 'PAUSED'
  const upcoming = match.status === 'SCHEDULED' || match.status === 'TIMED'
  const hasScore = match.score?.homeTeamGoals != null && match.score.awayTeamGoals != null
  const teams = [
    { team: match.homeTeam, goals: match.score?.homeTeamGoals },
    { team: match.awayTeam, goals: match.score?.awayTeamGoals },
  ]

  return (
    <article className={cn('broadcast-panel relative min-w-0 transition-colors hover:border-primary/45',
      live && 'border-live/60')}>
      <div className="flex items-center justify-between gap-2 border-b bg-muted/25 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <StatusBadge status={match.status} />
          {match.competition && <span className="truncate text-xs font-medium text-muted-foreground">{match.competition.name}</span>}
        </div>
        <time dateTime={match.utcDate} className="shrink-0 font-mono text-[11px] text-muted-foreground">
          {format.dateTime(date, { hour: 'numeric', minute: '2-digit', timeZone })}
        </time>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] divide-x">
        <ul className="space-y-1.5 px-3 py-2.5 sm:px-4">
          {teams.map(({ team, goals }) => (
            <li key={team.id}>
              <Link href={`/teams/${team.id}`} className="flex min-h-8 items-center gap-2.5 text-sm font-semibold hover:text-primary" title={team.name}>
                <TeamCrest team={team} size={25} />
                <span className="min-w-0 flex-1 truncate">{team.shortName || team.name}</span>
                {hasScore && <span className="shrink-0 font-mono text-lg font-bold tabular-nums">{goals}</span>}
              </Link>
            </li>
          ))}
        </ul>
        <Link href={`/matches/${match.id}`}
          className="flex min-w-13 flex-col items-center justify-center gap-1 px-2 text-primary transition-colors hover:bg-muted sm:px-3"
          aria-label={`${t('details')} · ${match.homeTeam.name} ${t('versus')} ${match.awayTeam.name}`}>
          <ArrowUpRight className="size-4" aria-hidden="true" />
          <span aria-hidden="true" className="text-[10px] font-bold uppercase">{t('details')}</span>
        </Link>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-t px-3 py-2 font-mono text-[11px] text-muted-foreground sm:px-4">
        <span>{format.dateTime(date, { dateStyle: 'medium', timeZone })}</span>
        {match.score?.homeTeamGoalsHT != null && match.score.awayTeamGoalsHT != null && (
          <span>{t('halfTimeScore', { home: match.score.homeTeamGoalsHT, away: match.score.awayTeamGoalsHT })}</span>
        )}
      </div>

      {match.prediction && upcoming && (
        <div className="space-y-2 border-t px-3 py-3 sm:px-4">
          <DataSourceLabel kind="model" />
          <div aria-hidden="true" className="flex h-1 overflow-hidden">
            <span className="bg-secondary" style={{ width: `${match.prediction.homeWin}%` }} />
            <span className="bg-muted-foreground" style={{ width: `${match.prediction.draw}%` }} />
            <span className="bg-live" style={{ width: `${match.prediction.awayWin}%` }} />
          </div>
          <div className="flex justify-between gap-1 text-[11px] text-muted-foreground">
            <span>{match.homeTeam.shortName} {match.prediction.homeWin.toFixed(0)}%</span>
            <span>{t('draw')} {match.prediction.draw.toFixed(0)}%</span>
            <span>{match.awayTeam.shortName} {match.prediction.awayWin.toFixed(0)}%</span>
          </div>
        </div>
      )}
    </article>
  )
})
