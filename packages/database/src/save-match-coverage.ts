import type { PrismaClient } from '@prisma/client'
import { MATCH_COVERAGE_KEY, type CoverageFixture, type MatchCoverage } from './match-coverage'

export async function saveMatchCoverage(
  db: Pick<PrismaClient, '$executeRaw'>, fixture: CoverageFixture, coverage: MatchCoverage,
  fillMissingOnly = false,
) {
  const score = fixture.score
  if (!score || !Object.keys(coverage).length) return 0

  // Merge only the supplied sections and make sure the fixture and result used
  // for verification have not been changed since the upstream request.
  return db.$executeRaw`
    UPDATE matches SET "rawData" = jsonb_set(
      CASE WHEN jsonb_typeof("rawData") = 'object' THEN "rawData" ELSE '{}'::jsonb END,
      ARRAY[${MATCH_COVERAGE_KEY}]::text[],
      CASE WHEN ${fillMissingOnly}
        THEN ${JSON.stringify(coverage)}::jsonb || COALESCE("rawData" -> ${MATCH_COVERAGE_KEY}, '{}'::jsonb)
        ELSE COALESCE("rawData" -> ${MATCH_COVERAGE_KEY}, '{}'::jsonb) || ${JSON.stringify(coverage)}::jsonb
      END
    )
    WHERE id = ${fixture.id} AND "utcDate" = ${fixture.utcDate} AND "homeTeamId" = ${fixture.homeTeam.id}
      AND "awayTeamId" = ${fixture.awayTeam.id} AND status = 'FINISHED'
      AND EXISTS (SELECT 1 FROM match_scores WHERE "matchId" = matches.id
        AND "homeTeamGoals" = ${score.homeTeamGoals} AND "awayTeamGoals" = ${score.awayTeamGoals})
  `
}
