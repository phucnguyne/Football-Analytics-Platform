export function isGoalkeeper(position?: string | null) {
  return /^(gk|g|goal[\s_-]*keeper|goalie|keeper)$/i.test(position?.trim() ?? '')
}

const radarLimits = {
  xG: 1, xA: 0.6, shotsPer90: 5, passCompletion: 100, progressivePasses: 10,
  dribblesSuccess: 100, tacklesPer90: 5, interceptions: 4, goalsPer90: 1, assistsPer90: 0.6,
  savesPer90: 5, savePercentage: 100, goalsConcededPer90: 3, passesPer90: 55, averageRating: 10,
} as const

type RadarMetric = keyof typeof radarLimits
type TableMetric = Exclude<RadarMetric, 'goalsPer90' | 'assistsPer90'> |
  'matchesPlayed' | 'minutesPlayed' | 'goals' | 'assists' | 'saves' | 'goalsConceded' |
  'shotsTotal' | 'shotsOnTarget' | 'tacklesTotal' | 'interceptionsTotal' | 'blocks' | 'clearances' |
  'recoveries' | 'aerialDuelsWon' | 'groundDuelsWon' | 'touches'
export type PlayerMetric = TableMetric | RadarMetric
export type PlayerMetricValues = Partial<Record<PlayerMetric, number | null>>

const sharedTable = ['matchesPlayed', 'minutesPlayed', 'passCompletion'] as const
const outfieldTable: readonly TableMetric[] = [
  'goals', 'assists', 'xG', 'xA', 'shotsTotal', 'shotsOnTarget', 'shotsPer90',
  'progressivePasses', 'dribblesSuccess', 'tacklesTotal', 'tacklesPer90', 'interceptionsTotal', 'interceptions',
  'blocks', 'clearances', 'recoveries', 'aerialDuelsWon', 'groundDuelsWon', 'touches',
]
const goalkeeperTable: readonly TableMetric[] = [
  'saves', 'savesPer90', 'savePercentage', 'goalsConceded', 'goalsConcededPer90', 'passesPer90', 'averageRating',
]

const outfieldRadar: readonly RadarMetric[] = [
  'xG', 'xA', 'shotsPer90', 'passCompletion', 'progressivePasses', 'tacklesPer90', 'interceptions',
  'dribblesSuccess', 'goalsPer90', 'assistsPer90',
]
const goalkeeperRadar: readonly RadarMetric[] = [
  'savesPer90', 'savePercentage', 'goalsConcededPer90', 'passCompletion', 'passesPer90', 'averageRating',
]

export function playerTableMetrics(goalkeeper: boolean) {
  return [...sharedTable, ...(goalkeeper ? goalkeeperTable : outfieldTable)]
}

export function playerMetricValue(stats: PlayerMetricValues | null | undefined, metric: PlayerMetric): number | null {
  if (!stats) return null
  const value = stats[metric]
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (metric !== 'goalsPer90' && metric !== 'assistsPer90') return null
  const total = metric === 'goalsPer90' ? stats.goals : stats.assists
  return typeof total === 'number' && Number.isFinite(total) && stats.minutesPlayed && stats.minutesPlayed > 0
    ? total * 90 / stats.minutesPlayed : null
}

export function playerRadarMetrics(goalkeeper: boolean) {
  return goalkeeper ? goalkeeperRadar : outfieldRadar
}

export function normalizeRadarMetric(metric: RadarMetric, value: number) {
  const scaled = Math.min(100, Math.max(0, value * 100 / radarLimits[metric]))
  return metric === 'goalsConcededPer90' ? 100 - scaled : scaled
}
