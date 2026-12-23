/// <reference types="node" />
/**
 * Football API client backed by football-data.org.
 * Free tier: 100 requests/day. The API key stays on the server; requests use
 * the app's API routes as a proxy.
 */
import { getClubBrand } from './club-stadiums'
import type {
  FootballDataMatch,
  FootballDataMatchDetail,
  FootballDataPerson,
  FootballDataStanding,
  FootballDataTeam,
  Match,
  Team,
  Player,
  Standing,
  League,
  MatchStatus,
  Position,
} from '../types/TypesBarrel'
import type { TeamHistoryMatch } from '../types/football-data'

// ── Simple in-memory cache ────────────────────────────────────
const cache = new Map<string, { data: unknown; ts: number }>()
const TTL = 5 * 60 * 1000 // 5 minutes

async function cached<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.ts < TTL) return hit.data as T
  const data = await fetcher()
  cache.set(key, { data, ts: Date.now() })
  return data
}

// ── TheSportsDB helpers (disabled) ────────────────────────────
// async function sdbFetch<T>(path: string): Promise<T> {
//   const res = await fetch(`${SPORTS_DB}${path}`, { next: { revalidate: 300 } })
//   if (!res.ok) throw new Error(`SportsDB error: ${res.status}`)
//   return res.json()
// }

async function fdFetch<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`)   // e.g. /api/matches?competition=PL
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? `API error: ${res.status}`)
  }
  return res.json()
}

// ══════════════════════════════════════════════════════════════
//  PUBLIC API
// ══════════════════════════════════════════════════════════════

// /** (disabled) Fetch all teams in a league. leagueId = TheSportsDB league id */
// export async function getTeams(leagueId: string): Promise<Team[]> {
//   return cached(`teams:${leagueId}`, async () => {
//     const data = await sdbFetch<{ teams: unknown[] }>(`/lookup_all_teams.php?id=${leagueId}`)
//     return (data.teams ?? []).map(normalizeTeam)
//   })
// }

/** Fetch all teams in a competition. competitionCode e.g. 'PL' */
export async function getTeams(competitionCode: string, seasonId?: string): Promise<Team[]> {
  return cached(`teams:${competitionCode}:${seasonId ?? 'current'}`, async () => {
    const query = seasonId ? `?seasonYear=${encodeURIComponent(seasonId)}` : ''
    const data = await fdFetch<{ teams: FootballDataTeam[] }>(`/competitions/${competitionCode}/teams${query}`)
    return (data.teams ?? []).map(normalizeTeamProfile)
  })
}

// /** (disabled) Fetch single team details */
// export async function getTeam(teamId: string): Promise<Team | null> {
//   return cached(`team:${teamId}`, async () => {
//     const data = await sdbFetch<{ teams: unknown[] }>(`/lookupteam.php?id=${teamId}`)
//     const t = data.teams?.[0]
//     return t ? normalizeTeam(t) : null
//   })
// }

/** Fetch single team details */
export async function getTeam(teamId: string): Promise<Team | null> {
  return cached(`team:${teamId}`, async () => {
    const t = await fdFetch<FootballDataTeam>(`/teams/${teamId}`)
    return t ? normalizeTeamProfile(t) : null
  })
}

// /** (disabled) Fetch all players in a team */
// export async function getPlayers(teamId: string): Promise<Player[]> {
//   return cached(`players:${teamId}`, async () => {
//     const data = await sdbFetch<{ player: unknown[] }>(`/lookup_all_players.php?id=${teamId}`)
//     return (data.player ?? []).map(normalizePlayer)
//   })
// }

/** Fetch all players (squad) for a team */
export async function getPlayers(teamId: string, competition?: string): Promise<Player[]> {
  return cached(`players:roster:${teamId}:${competition ?? ''}`, async () => {
    const params = new URLSearchParams({ teamId, limit: '50' })
    if (competition) params.set('competition', competition)
    const data = await fdFetch<{ players: FootballDataPerson[] }>(
      `/persons?${params}`,
    )
    return (data.players ?? []).map((player) => normalizePlayer(player, teamId))
  })
}

// /** (disabled) Fetch single player */
// export async function getPlayer(playerId: string): Promise<Player | null> {
//   return cached(`player:${playerId}`, async () => {
//     const data = await sdbFetch<{ results: unknown[] }>(`/lookupplayer.php?id=${playerId}`)
//     const p = data.results?.[0]
//     return p ? normalizePlayer(p) : null
//   })
// }

/** Fetch single player */
export async function getPlayer(playerId: string): Promise<Player | null> {
  return cached(`player:${playerId}`, async () => {
    const p = await fdFetch<FootballDataPerson & { currentTeam?: FootballDataTeam }>(`/persons/${playerId}`)
    return p ? normalizePlayer(p, String(p.currentTeam?.id ?? '0')) : null
  })
}

// /** (disabled) Last 5 matches for a team */
// export async function getTeamRecentMatches(teamId: string): Promise<Match[]> {
//   return cached(`matches:team:${teamId}`, async () => {
//     const data = await sdbFetch<{ results: unknown[] }>(`/eventslast.php?id=${teamId}`)
//     return (data.results ?? []).map(normalizeMatch)
//   })
// }

/** Recent finished matches for a team (last 5) */
export async function getTeamRecentMatches(teamId: string): Promise<Match[]> {
  return cached(`matches:team:${teamId}`, async () => {
    const data = await fdFetch<{ matches: FootballDataMatch[] }>(`/teams/${teamId}/matches?status=FINISHED&limit=5`)
    return (data.matches ?? []).map(normalizeMatch)
  })
}

// /** (disabled) All matches in a league (last results) */
// export async function getLeagueMatches(leagueId: string): Promise<Match[]> {
//   return cached(`matches:league:${leagueId}`, async () => {
//     const data = await sdbFetch<{ results: unknown[] }>(`/eventslastleague.php?id=${leagueId}`)
//     return (data.results ?? []).map(normalizeMatch)
//   })
// }

/** All matches in a competition (full season schedule) */
export async function getLeagueMatches(competitionCode: string, seasonId?: string): Promise<Match[]> {
  return cached(`matches:competition:${competitionCode}:${seasonId ?? 'current'}`, async () => {
    const query = seasonId ? `?seasonYear=${encodeURIComponent(seasonId)}` : ''
    const data = await fdFetch<{ matches: FootballDataMatch[] }>(`/competitions/${competitionCode}/matches${query}`)

    return (data.matches ?? []).map(normalizeMatch)
  })
}

/** Fetch single match details */
export function getMatch(matchId: string): Promise<FootballDataMatchDetail> {
  return fdFetch<FootballDataMatchDetail>(`/matches/${matchId}`)
}

/** All recorded fixtures and results for a club. */
export async function getTeamAllMatches(teamId: string): Promise<TeamHistoryMatch[]> {
  return cached(`matches:team:history:${teamId}`, async () => {
    const matches: TeamHistoryMatch[] = []
    let offset: number | null = 0
    while (offset !== null) {
      const data: { matches: TeamHistoryMatch[]; nextOffset?: number | null } = await fdFetch(`/teams/${teamId}/matches?offset=${offset}`)
      matches.push(...(data.matches ?? []))
      const next = data.nextOffset
      if (next != null && (!Number.isSafeInteger(next) || next <= offset)) throw new Error('Invalid team match pagination')
      offset = next ?? null
    }
    return matches
  })
}

/** Live and in-play Premier League matches */
export async function getLiveMatches(): Promise<Match[]> {
  return cached('matches:live', async () => {
    const data = await fdFetch<{ matches: FootballDataMatch[] }>('/matches?status=IN_PLAY,PAUSED')
    return (data.matches ?? []).map(normalizeMatch)
  })
}

/** Standings table for a competition */
export async function getStandings(competition = 'PL', seasonId?: string): Promise<Standing[]> {
  const tables = await getStandingTables(competition, seasonId)
  return tables[0]?.rows ?? []
}

export async function getStandingTables(competition: string, seasonId?: string) {
  return cached(`standings:${competition}:${seasonId ?? 'current'}`, async () => {
    const query = seasonId ? `?seasonYear=${encodeURIComponent(seasonId)}` : ''
    const data = await fdFetch<{ standings: FootballDataStanding[] }>(`/competitions/${competition}/standings${query}`)
    const tables = (data.standings ?? []).filter((standing) => standing.table?.length)
    const totals = tables.filter((standing) => standing.type === 'TOTAL')
    return (totals.length ? totals : tables.slice(0, 1)).map((standing) => ({
      group: standing.group?.startsWith('GROUP_') ? standing.group.slice(6) : null,
      rows: (standing.table ?? []).map(normalizeStanding),
    }))
  })
}

// ══════════════════════════════════════════════════════════════
//  NORMALIZERS  (map football-data.org shapes → shared types)
// ══════════════════════════════════════════════════════════════
function normalizeTeam(t: FootballDataTeam): Team {
  return {
    id:        String(t.id),
    name:      t.name,
    shortName: t.shortName ?? t.tla ?? t.name?.slice(0, 3).toUpperCase(),
    crest:     t.crest ?? undefined,
    founded:   t.founded ?? undefined,
    venue:     t.venue ?? undefined,
    homeStadium: t.homeStadium,
    clubColors: t.clubColors ?? undefined,
    address:   t.address ?? undefined,
    website:   t.website ?? undefined,
    coach:     t.coach?.id && t.coach.name ? {
      id: String(t.coach.id),
      name: t.coach.name,
      dateOfBirth: t.coach.dateOfBirth ?? undefined,
      nationality: t.coach.nationality ?? undefined,
      photo: t.coach.photo && /^https:\/\/media\.api-sports\.io\/football\/coachs\/[1-9]\d*\.png$/.test(t.coach.photo)
        ? t.coach.photo : undefined,
      career: t.coach.career,
    } : undefined
  }
}

function normalizeTeamProfile(data: FootballDataTeam): Team {
  const team = normalizeTeam(data)
  const stadium = getClubBrand(team.id, team.name)?.stadium
  return stadium ? { ...team, venue: stadium.name } : team
}

function normalizePlayer(p: FootballDataPerson, teamId: string): Player {
  return {
    id:           String(p.id),
    name:         p.name,
    position:     mapPosition(p.position ?? ''),
    dateOfBirth:  p.dateOfBirth ?? undefined,
    nationality:  p.nationality ?? undefined,
    photo:        p.photo ?? undefined,
    shirtNumber:  p.shirtNumber ?? undefined,
    teamId,
  }
}

// /** (disabled) TheSportsDB shape normalizer */
// function normalizeMatchSDB(m: unknown): Match {
//   return {
//     id:      String(m.idEvent ?? m.id),
//     utcDate: m.dateEvent ?? m.utcDate ?? new Date().toISOString(),
//     status:  mapStatus(m.strStatus ?? m.status),
//     stage:   m.strRound ?? m.stage,
//     homeTeam: { id: String(m.idHomeTeam ?? '0'), name: m.strHomeTeam ?? '', shortName: '' },
//     awayTeam: { id: String(m.idAwayTeam ?? '0'), name: m.strAwayTeam ?? '', shortName: '' },
//     homeGoals: m.intHomeScore != null ? parseInt(m.intHomeScore) : null,
//     awayGoals: m.intAwayScore != null ? parseInt(m.intAwayScore) : null,
//     competition: { id: String(m.idLeague ?? '0'), name: m.strLeague ?? '', code: '' },
//     score: m.intHomeScore != null ? {
//       homeTeamGoals: parseInt(m.intHomeScore),
//       awayTeamGoals: parseInt(m.intAwayScore),
//     } : undefined,
//   }
// }
//
// function mapStatus(s: string): MatchStatus {
//   const map: Record<string, MatchStatus> = {
//     'Match Finished': 'FINISHED', 'FT': 'FINISHED',
//     'Not Started': 'SCHEDULED',
//     'In Progress': 'IN_PLAY', 'HT': 'PAUSED',
//     'Postponed': 'POSTPONED', 'Cancelled': 'CANCELLED',
//   }
//   return map[s] ?? 'SCHEDULED'
// }

function normalizeMatch(m: FootballDataMatch): Match {
  return {
    id:      String(m.id),
    utcDate: m.utcDate,
    status:  m.status as MatchStatus,
    minute:  m.minute ?? undefined,
    stage:   m.stage ?? undefined,
    matchday: m.matchday ?? undefined,
    homeTeam: normalizeTeam(m.homeTeam),
    awayTeam: normalizeTeam(m.awayTeam),
    homeGoals: m.score?.fullTime?.home ?? null,
    awayGoals: m.score?.fullTime?.away ?? null,
    competition: normalizeLeague(m.competition),
    score: m.score ? {
      homeTeamGoals: m.score.fullTime?.home ?? null,
      awayTeamGoals: m.score.fullTime?.away ?? null,
      homeTeamGoalsHT: m.score.halfTime?.home ?? null,
      awayTeamGoalsHT: m.score.halfTime?.away ?? null,
    } : undefined,
  }
}

function normalizeLeague(c: FootballDataMatch['competition']): League {
  return {
    id:     String(c?.id ?? '0'),
    name:   c?.name ?? '',
    code:   c?.code ?? '',
    emblem: c?.emblem ?? undefined,
  }
}

function normalizeStanding(s: FootballDataStanding): Standing {
  return {
    position:       s.position,
    team:           normalizeTeam(s.team),
    playedGames:    s.playedGames,
    won:            s.won,
    draw:           s.draw,
    lost:           s.lost,
    points:         s.points,
    goalsFor:       s.goalsFor,
    goalsAgainst:   s.goalsAgainst,
    goalDifference: s.goalDifference,
  }
}



function mapPosition(p: string): Position {
  const s = p?.toUpperCase() ?? ''
  if (s.includes('GOAL') || s.includes('KEEPER')) return 'GOALKEEPER'
  if (s.includes('BACK') || s.includes('DEF'))     return 'DEFENDER'
  if (s.includes('MID'))                           return 'MIDFIELDER'
  return 'FORWARD'
}
