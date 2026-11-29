export interface HeatPoint {
  x: number // 0 to 100 (% of pitch length, 0 = own goal, 100 = opponent goal)
  y: number // 0 to 100 (% of pitch width, 0 = left touchline, 100 = right touchline)
  intensity: number // 0.1 to 1.0
}

export interface ZoneBreakdown {
  leftFlank: number
  center: number
  rightFlank: number
  defensiveThird: number
  middleThird: number
  attackingThird: number
  boxTouches: number
  totalTouches: number
}

export interface PassingNode {
  id: number
  name: string
  shortName: string
  shirtNumber: number
  position: string
  x: number // Average x coordinate (0 to 100)
  y: number // Average y coordinate (0 to 100)
  touches: number
}

export interface PassingLink {
  source: number // Player ID
  target: number // Player ID
  count: number // Number of passes between them
  direction: 'source_to_target' | 'target_to_source' | 'bidirectional'
}

export interface BuildUpMetrics {
  /** Possession percentage (0-100) */
  possession: number
  /** Build-up style preference */
  buildUpStyle: 'Short-Passing' | 'Direct' | 'Mixed' | 'Long-Ball'
  /** Avg passes per sequence before a final-third entry */
  passesPerSequence: number
  /** Final-third entry method breakdown (%) */
  finalThirdEntries: {
    carry: number    // dribble / progressive carry
    pass: number     // ground or aerial pass
    setPiece: number // corner / throw-in / free kick
  }
  /** Progressive carries per 90 minutes */
  progressiveCarriesPer90: number
  /** Field zones where team most often triggers the press (% of press events) */
  pressTriggerZones: {
    ownHalf: number
    middleThird: number
    highPress: number // opponent half
  }
  /** Ball retention under pressure (%) */
  retentionUnderPressure: number
  /** Vertical compactness: distance between def/att lines (metres, lower = more compact) */
  compactness: number
  /** Counter-attack speed: avg seconds from regain to shot attempt */
  counterAttackSpeed: number
  /** PPDA split: own half vs opponent half */
  ppdaOwn: number
  ppdaOpp: number
}

export interface TeamTactics {
  id: number
  name: string
  shortName: string
  crest?: string
  formation: string
  ppda: number // Passes Allowed Per Defensive Action (e.g. 8.5)
  fieldTilt: number // Percentage (0-100)
  highPressEfficiency: number // Percentage
  avgPassLength: number // meters
  defensiveLineHeight: 'Deep' | 'Mid' | 'High'
  turnoversWonHigh: number
  counterPressRecoveries: number
  /** Phase 11: Attacking build-up & ball control metrics */
  buildUp: BuildUpMetrics
  passingNetwork: {
    nodes: PassingNode[]
    links: PassingLink[]
    topCombinations: { from: string; to: string; count: number }[]
    centralPlayer: string
  }
  heatmaps: {
    teamPoints: HeatPoint[]
    players: Record<number, { points: HeatPoint[]; zones: ZoneBreakdown }>
  }
}
