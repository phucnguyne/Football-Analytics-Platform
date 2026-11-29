'use client'

import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { TeamCrest } from '@/components/teams/TeamCrest'
import type { FootballDataMatchEvent, FootballDataTeam, MatchFormResult } from '@/types/football-data'

export function MatchForm({ teams }: {
  teams: { team: FootballDataTeam; results: MatchFormResult[] }[]
}) {
  const t = useTranslations('Match')
  const format = useFormatter()

  return (
    <section id="match-form" className="scroll-mt-32 rounded-2xl border bg-card p-5 sm:p-6">
      <h2 className="text-xl font-bold">{t('formGuide')}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t('formGuideDescription')}</p>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {teams.map(({ team, results }) => results.length > 0 && (
          <div key={team.id} className="min-w-0 rounded-xl border">
            <h3 className="flex items-center gap-2 border-b px-3 py-3 text-sm font-semibold sm:px-4">
              <TeamCrest team={team} size={22} />
              {team.shortName || team.name}
            </h3>
            <ul className="divide-y">
              {results.map((result) => {
                const outcome = result.scored > result.conceded ? 'win' : result.scored < result.conceded ? 'loss' : 'draw'
                const color = { win: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400', loss: 'bg-red-500/15 text-red-600 dark:text-red-400', draw: 'bg-muted text-muted-foreground' }[outcome]

                return (
                  <li key={result.id}>
                    <Link href={`/matches/${result.id}`} className="flex items-center gap-2 px-3 py-2.5 text-sm transition-colors hover:bg-muted/40 sm:px-4">
                      <span className={`grid size-6 shrink-0 place-items-center rounded text-xs font-bold ${color}`}>
                        <span aria-hidden="true">{t(`${outcome}Short`)}</span>
                        <span className="sr-only">{t(outcome)}</span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{result.opponent.shortName || result.opponent.name}</p>
                        <time dateTime={result.utcDate} className="block text-xs text-muted-foreground">
                          {format.dateTime(new Date(result.utcDate), { day: 'numeric', month: 'short', year: 'numeric' })}
                        </time>
                      </div>
                      <span className="shrink-0 tabular-nums font-bold">{result.scored}–{result.conceded}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}

export function MatchEvents({ events }: { events: FootballDataMatchEvent[] }) {
  const t = useTranslations('Match')

  return (
    <section id="match-events" className="scroll-mt-32 rounded-2xl border bg-card p-5 sm:p-6">
      <h2 className="text-xl font-bold">{t('events')}</h2>
      <ol className="mt-4 divide-y">
        {events.map((event, index) => (
          <li key={index} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 py-3">
            <span className="grid min-w-10 place-items-center rounded-md bg-muted px-1.5 py-1 text-xs font-bold tabular-nums">
              {event.minute ?? '—'}&apos;{event.injuryTime ? `+${event.injuryTime}` : ''}
            </span>
            <div className="min-w-0 text-sm">
              {event.eventType === 'goal' && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span aria-hidden="true">⚽</span>
                  <span className="font-semibold">{event.scorer?.name ?? t('goalEvent')}</span>
                  {event.assist?.name && <span className="text-xs text-muted-foreground">{t('assist', { name: event.assist.name })}</span>}
                  {event.type === 'PENALTY' && <span className="text-xs text-muted-foreground">{t('penalty')}</span>}
                  {['OWN', 'OWN_GOAL'].includes(event.type ?? '') && <span className="text-xs text-muted-foreground">{t('ownGoal')}</span>}
                </div>
              )}
              {event.eventType === 'booking' && (
                <div className="flex flex-wrap items-center gap-2">
                  <span aria-hidden="true">{['YELLOW_CARD', 'YELLOW'].includes(event.card ?? '') ? '🟨' : '🟥'}</span>
                  {event.player?.name && <span className="font-medium">{event.player.name}</span>}
                  <span className="text-muted-foreground">
                    {t(['YELLOW_CARD', 'YELLOW'].includes(event.card ?? '') ? 'yellowCard' : 'redCard')}
                  </span>
                </div>
              )}
              {event.eventType === 'sub' && (
                <div className="flex flex-wrap items-center gap-2">
                  <span aria-hidden="true">🔄</span>
                  {event.playerIn?.name && <span className="font-medium text-primary">↑ {event.playerIn.name}</span>}
                  {event.playerOut?.name && <span className="text-muted-foreground">↓ {event.playerOut.name}</span>}
                  {!event.playerIn?.name && !event.playerOut?.name && <span>{t('substitution')}</span>}
                </div>
              )}
              {event.team?.name && <p className="mt-1 text-xs text-muted-foreground">{event.team.name}</p>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function MatchLineups({ teams }: { teams: FootballDataTeam[] }) {
  const t = useTranslations('Match')

  return (
    <section id="match-lineups" className="scroll-mt-32 rounded-2xl border bg-card p-5">
      <h2 className="text-lg font-bold">{t('lineup')}</h2>
      <div className="mt-4 space-y-5">
        {teams.map((team) => (
          <div key={team.id}>
            <h3 className="flex flex-wrap items-center gap-2 border-b pb-2 text-sm font-semibold">
              <TeamCrest team={team} size={20} />
              {team.shortName || team.name}
              {team.formation && <span className="ml-auto text-xs text-muted-foreground">{team.formation}</span>}
            </h3>
            <ul className="space-y-1 pt-2">
              {team.lineup?.map((player) => (
                <li key={player.id} className="flex items-baseline gap-2 text-sm">
                  <span className="w-6 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{player.shirtNumber ?? ''}</span>
                  <Link href={`/players/${player.profileId ?? player.id}`}
                    className="rounded-sm text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                    {player.name}
                  </Link>
                  {player.position === 'SUB_IN' && <span className="text-xs text-primary">{t('sub')}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}
