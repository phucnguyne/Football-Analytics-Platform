import 'server-only'
import { unstable_cache } from 'next/cache'
import { Prisma } from '@app/database'
import prisma from '@app/database/src/client'
import { MATCH_COVERAGE_KEY, matchStatKeys, readMatchCoverage } from '@app/database/src/match-coverage'

const team = { id: true, name: true, shortName: true, crest: true } as const

export const loadHomeReview = unstable_cache(async () => {
  const matches = await prisma.match.findMany({
    where: {
      status: 'FINISHED',
      utcDate: { lte: new Date() },
      score: { isNot: null },
      rawData: { path: [MATCH_COVERAGE_KEY, 'statistics'], not: Prisma.AnyNull },
    },
    select: {
      id: true,
      utcDate: true,
      rawData: true,
      homeTeam: { select: team },
      awayTeam: { select: team },
      score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
    },
    orderBy: [{ utcDate: 'desc' }, { id: 'desc' }],
    take: 10,
  })

  for (const { rawData, utcDate, score, ...match } of matches) {
    const recorded = readMatchCoverage(rawData).statistics
    if (!score || !recorded) continue
    const stats = matchStatKeys.flatMap((key) => {
      const stat = recorded.values?.[key]
      return typeof stat?.home === 'number' && Number.isFinite(stat.home)
        && typeof stat.away === 'number' && Number.isFinite(stat.away)
        ? [{ key, home: stat.home, away: stat.away }]
        : []
    })
    if (stats.length) return { ...match, kickoff: utcDate.toISOString(), score, stats, source: recorded.source }
  }
  return null
}, ['home-recorded-review'], { revalidate: 120 })

export type HomeReview = NonNullable<Awaited<ReturnType<typeof loadHomeReview>>>
