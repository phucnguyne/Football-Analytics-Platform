import prisma from '@app/database/src/client'
import { getCompetition, parseSeasonIdentifier } from '@/lib/competition-seasons'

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

  const league = competition.code === 'PL' ? { name: competition.name } : { id: competition.id }
  if (idParameter !== null && value !== undefined) {
    // Older clients sent a year in seasonId. A real local ID always takes precedence.
    const byId = await prisma.season.findUnique({ where: { id: value }, include: { league: true } })
    if (byId) {
      const belongs = 'name' in league ? byId.league.name === league.name : byId.leagueId === league.id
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
