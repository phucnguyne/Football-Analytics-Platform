import 'server-only'
import { readStatsBombEvents, type StatsBombEvent } from '@/lib/statsbomb'
import type {
  CoverageEvent, CoverageFixture, CoverageLineup, CoveragePlayer, MatchCoverage,
} from '@app/database/src/match-coverage'
import { sameTeam } from '@app/database/src/match-coverage'

const onTarget = new Set(['Goal', 'Saved', 'Saved to Post'])

function person(player?: StatsBombEvent['player']): CoveragePlayer | null {
  return player?.id && player.name ? { id: player.id, name: player.name } : null
}

export function statsBombCoverage(match: Pick<CoverageFixture, 'homeTeam' | 'awayTeam'>, events: StatsBombEvent[]): MatchCoverage {
  const home = match.homeTeam
  const away = match.awayTeam
  const teams = new Map([[home.id, home], [away.id, away]])
  const recorded = events.filter((event) => (event.period ?? 1) <= 4 &&
    event.team?.id !== undefined && teams.has(event.team.id))
  const starters = recorded.filter((event) => event.type?.name === 'Starting XI')
  const verifiedTeam = (team: typeof home) => starters.some((event) =>
    event.team?.id === team.id && sameTeam(event.team.name ?? '', team),
  )
  if (!verifiedTeam(home) || !verifiedTeam(away) ||
    !recorded.some((event) => event.period === 2 && event.type?.name === 'Half End')) return {}

  const counts = (test: (event: StatsBombEvent) => boolean) => {
    const items = recorded.filter(test)
    return {
      home: items.filter((event) => event.team?.id === home.id).length,
      away: items.filter((event) => event.team?.id === away.id).length,
    }
  }
  const shots = (event: StatsBombEvent) => event.type?.name === 'Shot'
  const lineups = starters.flatMap((event): CoverageLineup[] => {
    const players = (event.tactics?.lineup ?? []).flatMap((starter) => {
      const player = person(starter.player)
      return player ? [{ ...player, position: starter.position?.name, shirtNumber: starter.jersey_number }] : []
    })
    if (!players.length || event.team?.id === undefined) return []
    const formation = event.tactics?.formation
    return [{ teamId: event.team.id, formation: formation ? String(formation).split('').join('-') : undefined, players }]
  })
  const timeline = recorded.flatMap((event): CoverageEvent[] => {
    const team = teams.get(event.team?.id ?? -1)
    if (!team || event.minute === undefined) return []
    const base = { team, minute: event.minute, injuryTime: null }
    if (shots(event) && event.shot?.outcome?.name === 'Goal') {
      return [{ ...base, eventType: 'goal', scorer: person(event.player),
        type: event.shot.type?.name === 'Penalty' ? 'PENALTY' : 'REGULAR' }]
    }
    if (event.type?.name === 'Own Goal Against') {
      const opponent = team.id === home.id ? away : home
      return [{ ...base, team: opponent, eventType: 'goal', scorer: person(event.player), type: 'OWN' }]
    }
    const card = (event.foul_committed?.card?.name ?? event.bad_behaviour?.card?.name)?.toLowerCase()
    if (card?.includes('yellow') || card?.includes('red')) {
      return [{ ...base, eventType: 'booking', player: person(event.player),
        card: card.includes('red') || card.includes('second') ? 'RED_CARD' : 'YELLOW_CARD' }]
    }
    if (event.type?.name === 'Substitution') return [{
      ...base, eventType: 'sub', playerOut: person(event.player), playerIn: person(event.substitution?.replacement),
    }]
    return []
  })
  const source = 'statsbomb-open-data'
  return {
    statistics: { source, values: {
      shots: counts(shots),
      shotsOnTarget: counts((event) => shots(event) && onTarget.has(event.shot?.outcome?.name ?? '')),
      corners: counts((event) => event.type?.name === 'Pass' && event.pass?.type?.name === 'Corner'),
      fouls: counts((event) => event.type?.name === 'Foul Committed'),
    } },
    ...(timeline.length ? { events: { source, values: timeline } } : {}),
    ...(lineups.length ? { lineups: { source, values: lineups } } : {}),
  }
}

export async function loadStatsBombCoverage(match: CoverageFixture): Promise<MatchCoverage> {
  return statsBombCoverage(match, await readStatsBombEvents(match.id, true))
}
