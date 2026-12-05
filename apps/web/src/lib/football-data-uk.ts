import { fetchProvider } from '@/lib/provider-timing'
import { archiveDivision, archiveUrl, parseFootballResultsCsv, verifiedArchiveStatistics } from '@app/database/src/football-results-archive'
import { teamKey, type CoverageFixture } from '@app/database/src/match-coverage'
import { env } from '@/lib/env'

interface TeamRecord {
  id: number
  name: string
  shortName: string
  crest: string | null
}

function stableNegativeId(value: string): number {
  let hash = 2166136261
  for (const character of value) {
    hash ^= character.charCodeAt(0)
    hash = Math.imul(hash, 16777619)
  }
  return -((hash >>> 0) % 1_000_000_000 + 1)
}

function matchingTeam(name: string, teams: TeamRecord[]) {
  const key = teamKey(name)
  const candidates = teams.filter((team) => teamKey(team.name) === key || teamKey(team.shortName) === key)
  const withCrest = candidates.filter((team) => team.crest)
  if (withCrest.length === 1) return withCrest[0]
  return candidates.length === 1 ? candidates[0] : undefined
}

async function englishClubCatalog() {
  const response = await fetchProvider(`${env.FOOTBALL_DATA_API_URL}/teams?areas=2072&limit=500`, {
    headers: { 'X-Auth-Token': env.FOOTBALL_DATA_API_KEY },
    next: { revalidate: 86400 },
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  })
  if (!response.ok) return []
  const data = await response.json() as { teams?: TeamRecord[] }
  return (data.teams ?? []).filter((team) => team.name && team.shortName && team.crest)
}

export async function getFootballArchiveResults(seasonYear: number, division: string, revalidate = 86_400) {
  const response = await fetchProvider(archiveUrl(seasonYear, division), {
    headers: { 'User-Agent': 'FootballAnalyticsPlatform/1.0' },
    next: { revalidate },
    signal: AbortSignal.timeout(7000),
  })
  if (!response.ok) throw new Error(`Football results archive request failed (${response.status})`)
  return parseFootballResultsCsv(await response.text())
}

export async function getVerifiedArchiveStatistics(
  fixture: CoverageFixture,
  league: { name: string },
  season: { year: number; isCurrent: boolean },
) {
  const division = archiveDivision(league.name)
  if (!division || !fixture.score) return
  const results = await getFootballArchiveResults(season.year, division, season.isCurrent ? 3_600 : 86_400)
  return verifiedArchiveStatistics(fixture, results)
}

export async function getHistoricalPremierLeagueMatches(seasonYear: number, knownTeams: TeamRecord[]) {
  const rows = await getFootballArchiveResults(seasonYear, 'E0')
  const names = new Set(rows.flatMap((row) => [row.home, row.away]))
  const local = new Map([...names].map((name) => [name, matchingTeam(name, knownTeams)]))
  const catalog = [...local.values()].some((team) => !team?.crest) ? await englishClubCatalog().catch(() => []) : []
  const teams = new Map([...local].map(([name, team]) => [
    name, team?.crest ? team : matchingTeam(name, catalog) ?? team ?? {
      id: stableNegativeId(teamKey(name)), name, shortName: name, crest: null,
    },
  ]))
  return rows.map((row) => ({
    id: -(seasonYear * 1000 + row.rowIndex),
    utcDate: row.date,
    status: row.score.home !== null && row.score.away !== null ? 'FINISHED' as const : 'POSTPONED' as const,
    matchday: null,
    homeTeam: teams.get(row.home)!,
    awayTeam: teams.get(row.away)!,
    score: {
      winner: row.result === 'H' ? 'HOME_TEAM' : row.result === 'A' ? 'AWAY_TEAM' : row.result === 'D' ? 'DRAW' : null,
      duration: 'REGULAR',
      fullTime: row.score,
      halfTime: row.halfTime,
    },
    competition: { id: 2021, name: 'Premier League', code: 'PL' },
    season: { id: seasonYear, startDate: `${seasonYear}-08-01`, endDate: `${seasonYear + 1}-07-31` },
    source: 'football-data.co.uk' as const,
    statistics: row.statistics,
  }))
}

export async function getHistoricalPremierLeagueMatchById(matchId: number, knownTeams: TeamRecord[]) {
  if (matchId >= 0) return null
  const seasonYear = Math.floor(Math.abs(matchId) / 1000)
  if (seasonYear < 1993 || seasonYear > new Date().getFullYear()) return null
  const matches = await getHistoricalPremierLeagueMatches(seasonYear, knownTeams)
  return matches.find((match) => match.id === matchId) ?? null
}
