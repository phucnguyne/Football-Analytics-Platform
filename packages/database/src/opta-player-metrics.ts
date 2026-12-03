export const optaPlayerMetrics = {
  tacklesTotal: 'opta_tackles', interceptionsTotal: 'opta_interceptions', blocks: 'opta_blocks',
  clearances: 'opta_clearances', recoveries: 'opta_recoveries', aerialDuelsWon: 'opta_aerial_duels_won',
  groundDuelsWon: 'opta_ground_duels_won',
  goals: 'opta_goals', assists: 'opta_assists', shotsTotal: 'opta_shots', shotsOnTarget: 'opta_shots_on_target',
  xGTotal: 'opta_xg', xATotal: 'opta_xa',
  passesTotal: 'opta_passes', passesCompleted: 'opta_successful_passes', passCompletion: 'opta_pass_perc',
  chancesCreated: 'opta_chances_created', throughBallsCompleted: 'opta_successful_through_balls',
  progressiveCarries: 'opta_progressive_carries',
  foulsCommitted: 'opta_fouls_commited', yellowCards: 'opta_yellows', redCards: 'opta_reds',
  saves: 'opta_saves_made', savePercentage: 'opta_save_perc', goalsConceded: 'opta_goals_conceded',
  goalsPrevented: 'opta_goals_prevented', xgotConceded: 'opta_xgot_conceded',
} as const

export type OptaPlayerMetric = keyof typeof optaPlayerMetrics
