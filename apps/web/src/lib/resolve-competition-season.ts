import prisma from '@app/database/src/client'
import { currentPremierLeagueTeamWhere, getCompetition, isPremierLeagueClub, parseSeasonIdentifier } from '@/lib/competition-seasons'

export async function isPremierLeaguePerson(person: { currentTeam?: { id?: number; runningCompetitions?: { code?: string | null }[] | null } | null }) {
  const team = person.currentTeam
  if (!team?.id) return false
  if (isPremierLeagueClub(team)) return true
  if (team.runningCompetitions?.length) return false
  return !!await prisma.team.findUnique({ where: { id: team.id, ...currentPremierLeagueTeamWhere }, select: { id: true } })
}

export async function resolveCompetitionSeason(code: string, params: URLSearchParams) {
  const competition = getCompetition(code)
  if (!competition) return { error: 'Unsupported competition', status: 404 } as const

  const idParameter = params.get('seasonId')
  const yearParameter = params.get('seasonYear')
  const raw = yearParameter ?? idParameter
  const value = parseSeasonIdentifier(raw)
  const isYear = value !== undefined && value >= 1800 && value <= 9999
  if ((idParameter !== null && yearParameter !== null) ||
      (raw !== null && value === undefined) || (yearParameter !== null && !isYear)) {
    return { error: 'Invalid season', status: 400 } as const
  }

  const league = { name: competition.name }
  if (idParameter !== null && value !== undefined) {
    // Older clients sent a year in seasonId. A real local ID always takes precedence.
    const byId = await prisma.season.findUnique({ where: { id: value }, include: { league: true } })
    if (byId) {
      const belongs = byId.league.name === league.name
      if (!belongs) return { error: 'Season does not belong to this competition', status: 404 } as const
      return { competition, season: byId, year: byId.year, requested: true } as const
    }
    if (!isYear) return { error: 'Season not found for this competition', status: 404 } as const
  }

  const season = await prisma.season.findFirst({
    where: { league, ...(value === undefined ? { isCurrent: true } : { year: value }) },
    include: { league: true },
    orderBy: { startDate: 'desc' },
  })
  return { competition, season, year: season?.year ?? value, requested: value !== undefined } as const
}
