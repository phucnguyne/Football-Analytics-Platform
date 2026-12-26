/** Typed subset of football-data.org responses used by the web application. */
import type { CoverageBookingRecipient, CoveragePlayerId, MatchDetailSource } from '@app/database/src/match-coverage'
import type { CoachCareerEntry } from '@app/types'

export interface FootballDataTeam {
  id: number
  name: string
  shortName?: string
  tla?: string
  crest?: string | null
  founded?: number | null
  venue?: string | null
  homeStadium?: { name: string; image: string }
  clubColors?: string | null
  address?: string | null
  website?: string | null
  coach?: FootballDataCoach
  formation?: string | null
  lineup?: FootballDataLineupPlayer[]
  bench?: FootballDataBenchPlayer[]
}

export interface FootballDataPerson {
  id: number
  name: string
  position?: string | null
  section?: string | null
  dateOfBirth?: string | null
  nationality?: string | null
  shirtNumber?: number | null
  photo?: string | null
}

export interface FootballDataCoach extends Omit<FootballDataPerson, 'id'> {
  id: number | string
  contract?: { start?: string | null; until?: string | null }
  career?: CoachCareerEntry[]
}

export interface FootballDataLineupPlayer {
  id: CoveragePlayerId
  profileId?: string | number
  name: string
  position?: string | null
  shirtNumber?: number | null
}

export type FootballDataBenchPlayer = Omit<FootballDataLineupPlayer, 'id'> & { id?: CoveragePlayerId }

export interface FootballDataTeamDetail extends FootballDataTeam {
  squad?: FootballDataPerson[]
  players?: FootballDataPerson[]
  runningCompetitions?: FootballDataCompetition[]
}

export interface FootballDataCompetition {
  id: number
  name: string
  code?: string
  emblem?: string | null
}

export interface FootballDataScorePeriod {
  home: number | null
  away: number | null
}

export interface FootballDataScore {
  winner?: 'HOME_TEAM' | 'AWAY_TEAM' | 'DRAW' | null
  fullTime?: FootballDataScorePeriod
  halfTime?: FootballDataScorePeriod
  penalties?: FootballDataScorePeriod
}

export interface FootballDataMatch {
  id: number
  utcDate: string
  status: string
  minute?: number | null
  stage?: string | null
  matchday?: number | null
  homeTeam: FootballDataTeam
  awayTeam: FootballDataTeam
  competition?: FootballDataCompetition
  score?: FootballDataScore
}

export interface TeamHistoryMatch extends FootballDataMatch {
  season?: { year: number; endDate: string; isCurrent: boolean } | null
}

export interface FootballDataMatchEvent {
  eventType?: string
  minute?: number | null
  injuryTime?: number | null
  type?: string | null
  team?: { id: number; name?: string } | null
  player?: FootballDataLineupPlayer | null
  scorer?: FootballDataLineupPlayer | null
  assist?: FootballDataLineupPlayer | null
  playerOut?: FootballDataLineupPlayer | null
  playerSource?: 'pitch-api'
  bookingRecipient?: CoverageBookingRecipient
  playerIn?: FootballDataLineupPlayer | null
  card?: string | null
  x?: number | null
  y?: number | null
  xG?: number | null
  analyticsSource?: "REAL" | "GENERATED" | null
}

export interface FootballDataReferee {
  type?: string
  name?: string
  nationality?: string
}

export interface MatchStatPair {
  home: number | null
  away: number | null
}

export interface MatchStatistics {
  possession?: MatchStatPair
  shots?: MatchStatPair
  shotsOnTarget?: MatchStatPair
  corners?: MatchStatPair
  fouls?: MatchStatPair
  yellowCards?: MatchStatPair
  redCards?: MatchStatPair
}

export interface MatchFormResult {
  id: number
  utcDate: string
  opponent: Pick<FootballDataTeam, "id" | "name" | "shortName" | "crest">
  scored: number
  conceded: number
}

export interface MatchPredictionInputs {
  expectedGoals: { home: number; away: number }
  historyMatches: number
  cutoff: string
  source: 'premier-league-history' | 'season-results'
  cards?: Partial<Record<'yellowCards' | 'redCards', { average: number; matches: number; sources: MatchDetailSource[] }>>
}

export interface FootballDataMatchDetail extends FootballDataMatch {
  venue?: string | null
  goals?: FootballDataMatchEvent[]
  shots?: FootballDataMatchEvent[]
  bookings?: FootballDataMatchEvent[]
  substitutions?: FootballDataMatchEvent[]
  referees?: FootballDataReferee[]
  recentForm?: { home: MatchFormResult[]; away: MatchFormResult[] }
  statistics?: MatchStatistics
  source?: string
  prediction?: {
    homeWin: number
    draw: number
    awayWin: number
  } | null
  predictionInputs?: MatchPredictionInputs
}

export interface FootballDataStanding {
  type?: string
  group?: string | null
  stage?: string | null
  table?: FootballDataStanding[]
  position: number
  team: FootballDataTeam
  playedGames: number
  won: number
  draw: number
  lost: number
  points: number
  goalsFor: number
  goalsAgainst: number
  goalDifference: number
}
