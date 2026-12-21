import type { AccountProfile } from '@/lib/account/profile'

export const predictionChoices = ['HOME_WIN', 'DRAW', 'AWAY_WIN'] as const
export type PredictionChoice = typeof predictionChoices[number]
export const predictionModes = ['RESULT', 'SCORE'] as const
export type PredictionMode = typeof predictionModes[number]
export type PredictionOutcome = 'correct' | 'incorrect' | 'pending' | 'predictionRefunded' | 'predictionCancelled'

export type PredictionPick = {
  mode: PredictionMode
  prediction: PredictionChoice
  homeGoals: number | null
  awayGoals: number | null
  stake: number
  payout: number | null
  correct: boolean | null
  locked: boolean
  outcome: PredictionOutcome
  settledAt: string | null
}

export type MatchPicks = { picks: PredictionPick[]; stars: number }

export const predictionLabels = { HOME_WIN: 'home', DRAW: 'draw', AWAY_WIN: 'away' } as const
export const upcomingStatuses = ['SCHEDULED', 'TIMED'] as const

type Fixture = {
  id: number
  utcDate: string
  homeTeam: { name: string }
  awayTeam: { name: string }
}

export type PredictionHistoryItem = PredictionPick & {
  id: string
  createdAt: string
  match: Fixture
  finalScore: { home: number; away: number } | null
}

export type StarMovement = {
  id: number
  kind: 'INITIAL' | 'OPENING' | 'STAKE' | 'PAYOUT' | 'REFUND' | 'GRANT' | 'ADJUSTMENT'
  amount: number
  occurredAt: string | null
  match: Fixture | null
}

export type PredictionHistoryPage = {
  stars: number
  nextCursor: string | null
} & ({ view: 'predictions'; entries: PredictionHistoryItem[] } | { view: 'stars'; entries: StarMovement[] })

export type DashboardFixturesPage = {
  fixtures: Fixture[]
  nextFixtureCursor: string | null
}

export type DashboardTeamFixtures = DashboardFixturesPage & { fixtureCount: number }

export type DashboardData = DashboardFixturesPage & {
  pushPublicKey: string | null
  profile: AccountProfile
  stars: number
  fixtureCount: number
  fixturesByTeam: Record<number, DashboardTeamFixtures>
  teams: {
    id: number
    name: string
    shortName: string
    crest: string | null
    standing: { position: number; league: string } | null
  }[]
  predictions: PredictionHistoryItem[]
}

export function isEntityId(id: number) {
  return Number.isInteger(id) && id > 0 && id <= 2_147_483_647
}
