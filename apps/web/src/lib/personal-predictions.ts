import 'server-only'
import type { Prisma } from '@app/database'
import type { PredictionHistoryItem, PredictionPick } from '@/lib/dashboard'

export const predictionSelect = {
  id: true, mode: true, prediction: true, homeGoals: true, awayGoals: true,
  correct: true, stake: true, payout: true, createdAt: true, lockedAt: true, settledAt: true,
} as const

export const predictionMatchSelect = {
  id: true, utcDate: true, status: true,
  homeTeam: { select: { name: true } }, awayTeam: { select: { name: true } },
  score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
} as const

type Pick = Prisma.PredictionGetPayload<{ select: typeof predictionSelect }>
type Match = Prisma.MatchGetPayload<{ select: typeof predictionMatchSelect }>

export function toPredictionPick(row: Pick, match?: Match): PredictionPick {
  const { mode, prediction, homeGoals, awayGoals, stake, payout, lockedAt, settledAt } = row
  let correct = row.correct
  // Legacy free predictions did not have a settlement record. Grade those from the final score.
  if (stake === 0 && !settledAt && correct === null && match?.status === 'FINISHED' && match.score) {
    const { homeTeamGoals: home, awayTeamGoals: away } = match.score
    const result = home > away ? 'HOME_WIN' : home < away ? 'AWAY_WIN' : 'DRAW'
    correct = mode === 'SCORE' ? homeGoals === home && awayGoals === away : prediction === result
  }
  const outcome = payout === 1 ? 'predictionRefunded'
    : correct === true ? 'correct'
    : correct === false ? 'incorrect'
    : stake === 0 && (settledAt || match?.status === 'CANCELLED') ? 'predictionCancelled' : 'pending'
  return {
    mode, prediction, homeGoals, awayGoals, stake, payout, correct, outcome,
    locked: Boolean(lockedAt || stake === 1), settledAt: settledAt?.toISOString() ?? null,
  }
}

export function toPredictionHistoryItem(row: Pick & { match: Match }): PredictionHistoryItem {
  const { id, utcDate, homeTeam, awayTeam, status, score } = row.match
  return {
    ...toPredictionPick(row, row.match), id: row.id, createdAt: row.createdAt.toISOString(),
    match: { id, utcDate: utcDate.toISOString(), homeTeam, awayTeam },
    finalScore: status === 'FINISHED' && score ? { home: score.homeTeamGoals, away: score.awayTeamGoals } : null,
  }
}
