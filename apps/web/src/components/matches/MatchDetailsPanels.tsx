'use client'

import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { PitchCanvas } from '@/components/tactics/PitchCanvas'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import type { FootballDataMatchEvent, FootballDataTeam, MatchFormResult } from '@/types/football-data'

export function MatchForm({ teams }: {
  teams: { team: FootballDataTeam; results: MatchFormResult[] }[]
}) {
  const t = useTranslations('Match')
  const format = useFormatter()

  return (
    <section id="match-form" className="broadcast-panel scroll-mt-14 p-5 sm:p-6">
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

export function MatchEvents({ events, source }: { events: FootballDataMatchEvent[]; source?: string }) {
  const t = useTranslations('Match')

  return (
    <section id="match-events" className="broadcast-panel scroll-mt-14 p-5 sm:p-6">
      <h2 className="flex flex-wrap items-center gap-2 text-xl font-bold">{t('events')}
        {source === 'pitch-api' && <DataSourceLabel kind="real" detail="PitchAPI" />}
      </h2>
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
                  {(event.player?.name || event.bookingRecipient?.name) && <span className="font-medium">{event.player?.name || event.bookingRecipient?.name}</span>}
                  {!event.player?.name && !event.bookingRecipient?.name && <span className="text-xs text-muted-foreground">{t('bookingRecipientUnavailable')}</span>}
                  {!event.player?.name && event.bookingRecipient && <DataSourceLabel kind="real" detail={event.bookingRecipient.minute !== event.minute ? `SoccerDataAPI · ${event.bookingRecipient.minute}′` : 'SoccerDataAPI'} />}
                  {event.playerSource === 'pitch-api' && source !== 'pitch-api' && <DataSourceLabel kind="real" detail="PitchAPI" />}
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

function formationPositions(team: FootballDataTeam) {
  if (team.lineup?.length !== 11 || !team.formation?.match(/^[1-9](?:-[1-9]){2,4}$/)) return []
  const rows = [1, ...team.formation.split('-').map(Number)]
  if (rows.reduce((sum, length) => sum + length, 0) !== team.lineup.length) return []
  const starters = team.lineup
  let offset = 0
  return rows.flatMap((count, row) => {
    const group = starters.slice(offset, offset + count)
    offset += count
    return group.map((player, index) => ({
      player,
      x: 8 + 34 * row / (rows.length - 1),
      y: 7 + 86 * (index + 1) / (count + 1),
    }))
  })
}

export function MatchLineups({ teams, source }: { teams: FootballDataTeam[]; source?: string }) {
  const t = useTranslations('Match')
  const formations = teams.map(formationPositions)
  const hasPitch = teams.length === 2 && formations.every((players) => players.length === 11)

  return (
    <section id="match-lineups" className="mt-7 scroll-mt-14">
      <h2 className="mb-4 flex flex-wrap items-center gap-2 text-2xl font-black uppercase italic">{t('lineup')}
        {source === 'pitch-api' && <DataSourceLabel kind="real" detail="PitchAPI" />}
      </h2>
      <div className={hasPitch ? 'grid items-start gap-4 xl:grid-cols-[1.2fr_1fr]' : undefined}>
      {hasPitch && (
        <PitchCanvas className="!rounded-none">
          <div className="absolute inset-0">
            {formations.flatMap((team, side) => team.map(({ player, x, y }) => (
              <Link key={`${side}:${player.id}`} href={`/players/${player.profileId ?? player.id}`}
                aria-label={player.name} title={player.name}
                className="group absolute grid -translate-1/2 justify-items-center"
                style={{ left: `${side === 0 ? x : 100 - x}%`, top: `${y}%` }}>
                <span className={`grid size-6 place-items-center rounded-full border border-white/75 font-mono text-[10px] font-bold text-[#060a13] sm:size-8 sm:text-xs ${side === 0 ? 'bg-brand' : 'bg-[#5cb8ff]'}`}>
                  {player.shirtNumber ?? '·'}
                </span>
                <span aria-hidden="true" className="absolute top-full mt-1 hidden max-w-20 truncate bg-[#060a13]/85 px-1 text-center text-[9px] font-semibold text-white group-hover:block sm:block">
                  {player.name.split(' ').at(-1)}
                </span>
              </Link>
            )))}
          </div>
        </PitchCanvas>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {teams.map((team) => (
          <div key={team.id} className="broadcast-panel min-w-0">
            <h3 className="flex flex-wrap items-center gap-2 border-b bg-muted/45 px-3 py-2.5 text-sm font-bold">
              <TeamCrest team={team} size={20} />
              {team.shortName || team.name}
              {team.formation && <span className="ml-auto font-mono text-xs text-muted-foreground">{team.formation}</span>}
            </h3>
            <ul className="divide-y">
              {team.lineup?.map((player) => (
                <li key={player.id} className="flex items-baseline gap-2 px-2.5 py-1.5 text-sm">
                  <span className="w-6 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">{player.shirtNumber ?? ''}</span>
                  <Link href={`/players/${player.profileId ?? player.id}`}
                    className="rounded-sm text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                    {player.name}
                  </Link>
                  {player.position === 'SUB_IN' && <span className="text-xs text-primary">{t('sub')}</span>}
                </li>
              ))}
            </ul>
            {!!team.bench?.length && (
              <>
                <h4 className="border-y bg-muted/45 px-3 py-2 text-sm font-semibold">{t('bench')}</h4>
                <ul className="divide-y">
                  {team.bench.map((player) => {
                    const profileId = player.profileId ?? player.id
                    return (
                      <li key={`${player.id ?? player.shirtNumber}:${player.name}`} className="flex items-baseline gap-2 px-2.5 py-1.5 text-sm">
                        <span className="w-6 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">{player.shirtNumber ?? ''}</span>
                        {profileId ? <Link href={`/players/${profileId}`} className="text-primary hover:underline">{player.name}</Link> : player.name}
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </div>
        ))}
      </div>
      </div>
    </section>
  )
}
