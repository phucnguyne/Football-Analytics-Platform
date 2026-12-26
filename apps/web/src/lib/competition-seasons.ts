import type { Prisma } from '@app/database'

export const competitions = [
  { code: 'PL', id: 2021, name: 'Premier League', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' },
]

export const defaultCompetition = competitions[0]

// Historical imports use a different league ID, so scope by the canonical name.
export const premierLeagueWhere = { name: defaultCompetition.name }
export const premierLeagueMatchWhere = { league: premierLeagueWhere } satisfies Prisma.MatchWhereInput
export const currentPremierLeagueTeamWhere = {
  seasons: { some: { season: { league: premierLeagueWhere, isCurrent: true } } },
} satisfies Prisma.TeamWhereInput
export const premierLeagueTeamWhere = {
  OR: [
    { seasons: { some: { season: { league: premierLeagueWhere } } } },
    { standings: { some: { season: { league: premierLeagueWhere } } } },
    { homeMatches: { some: premierLeagueMatchWhere } },
    { awayMatches: { some: premierLeagueMatchWhere } },
    { playerSnapshots: { some: { season: { league: premierLeagueWhere } } } },
    { playerOptaSeasons: { some: { season: { league: premierLeagueWhere } } } },
  ],
} satisfies Prisma.TeamWhereInput

export const premierLeaguePlayerWhere = {
  OR: [
    { teams: { some: { to: null, rosterCurrent: true, team: currentPremierLeagueTeamWhere } } },
    { lineups: { some: { match: premierLeagueMatchWhere } } },
    { events: { some: { match: premierLeagueMatchWhere } } },
    { relatedEvents: { some: { match: premierLeagueMatchWhere } } },
    { matchStats: { some: { match: premierLeagueMatchWhere } } },
    { soccerDataMatchStats: { some: { match: premierLeagueMatchWhere } } },
    { seasonSnapshots: { some: { season: { league: premierLeagueWhere } } } },
    { optaSeasons: { some: { season: { league: premierLeagueWhere } } } },
  ],
} satisfies Prisma.PlayerWhereInput

export function isPremierLeagueClub(team?: { runningCompetitions?: { code?: string | null }[] | null } | null) {
  return team?.runningCompetitions?.some(({ code }) => code === defaultCompetition.code) === true
}

export function getCompetition(code: string | null) {
  return competitions.find((competition) => competition.code === code?.toUpperCase())
}

export function getCompetitionLeagueId(code: string): number | undefined {
  return getCompetition(code)?.id
}

export function parseSeasonIdentifier(value: string | null): number | undefined {
  if (!value || !/^[0-9]+$/.test(value)) return undefined
  const season = Number(value)
  return Number.isSafeInteger(season) && season > 0 && season <= 2147483647 ? season : undefined
}

export function getExternalSeasonQuery(seasonYear: number | undefined): string {
  return seasonYear ? `?season=${encodeURIComponent(seasonYear)}` : ''
}
