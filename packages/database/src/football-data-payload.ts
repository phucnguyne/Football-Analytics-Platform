import { z } from 'zod'

const id = z.number().int().positive().max(2_147_483_647)
const name = z.string().trim().min(1).max(200)
const metric = z.number().int().min(0).max(10_000)
const label = z.string().trim().max(250).nullish()
const date = z.iso.date()

export function publicWebsiteUrl(value: string | null | undefined) {
  if (!value || value.length > 2048 || /[\u0000-\u0020\\]/.test(value.trim())) return null
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !url.port &&
      /\.[a-z][a-z\d-]{1,62}$/i.test(url.hostname) && !/\.(?:localhost|local|internal|onion)$/i.test(url.hostname)
      ? value.trim() : null
  } catch { return null }
}

const link = z.string().nullish().transform(publicWebsiteUrl)
const photo = link.transform(value => value?.startsWith('https:') ? value : null)
const competition = z.object({ id: id.optional(), code: z.string().max(10).optional(), name: name.optional(), emblem: photo })

export const footballDataClub = z.object({
  id, name, shortName: label, tla: label, crest: photo, founded: metric.nullish(), venue: label,
})

const person = z.object({
  id, name, position: label, section: label, dateOfBirth: date.nullish(), nationality: label,
  shirtNumber: metric.nullish(), photo,
})

export const footballDataPerson = person.extend({ currentTeam: footballDataClub.extend({ name: name.optional(),
  runningCompetitions: z.array(competition).max(30).nullish(),
}).nullish() })

export const footballDataTeam = footballDataClub.extend({
  address: label, website: link, clubColors: label,
  coach: person.extend({ id: id.nullish(), name: name.nullish(), contract: z.object({
    start: z.string().regex(/^\d{4}-\d{2}(?:-\d{2})?$/).nullish(), until: label,
  }).nullish() }).nullish(),
  squad: z.array(person).max(200).nullish(), players: z.array(person).max(200).nullish(),
  runningCompetitions: z.array(competition).max(30).nullish(),
})

const season = z.object({ startDate: date, endDate: date }).refine(row => row.startDate <= row.endDate)
export const footballDataCompetition = competition.extend({ seasons: z.array(season).max(150).default([]), currentSeason: season.nullish() })
export const footballDataTeamList = z.object({ competition: competition.optional(), season: season.optional(), teams: z.array(footballDataTeam).max(64) })
export const footballDataClubList = footballDataTeamList.extend({ teams: z.array(footballDataClub).max(64) })
const goals = z.object({ home: metric.nullable(), away: metric.nullable() })
export const footballDataReferee = z.object({ id: id.optional(), type: label, name, nationality: label })
export const footballDataMatches = z.object({
  competition: competition.optional(),
  matches: z.array(z.object({
    id, utcDate: z.iso.datetime({ offset: true }), status: z.enum(['SCHEDULED', 'TIMED', 'IN_PLAY', 'PAUSED', 'FINISHED', 'POSTPONED', 'CANCELLED', 'SUSPENDED', 'AWARDED']),
    minute: metric.nullish(), matchday: metric.nullish(), stage: label, lastUpdated: z.iso.datetime({ offset: true }).nullish(),
    venue: label, referees: z.array(footballDataReferee).max(20).nullish(),
    homeTeam: footballDataClub, awayTeam: footballDataClub, season: season.optional(),
    score: z.object({ winner: z.enum(['HOME_TEAM', 'AWAY_TEAM', 'DRAW']).nullish(), duration: label,
      fullTime: goals.optional(), halfTime: goals.optional(), extraTime: goals.optional(), penalties: goals.optional() }).optional(),
  }).refine(row => row.homeTeam.id !== row.awayTeam.id)).max(450),
})

export const footballDataStandings = z.object({
  competition: competition.optional(), season: season.optional(),
  standings: z.array(z.object({ type: z.enum(['TOTAL', 'HOME', 'AWAY']), group: label, stage: label,
    table: z.array(z.object({ team: footballDataClub, position: id, playedGames: metric, won: metric,
      draw: metric, lost: metric, points: z.number().int().min(-100).max(10_000), goalsFor: metric, goalsAgainst: metric,
      goalDifference: z.number().int().min(-10_000).max(10_000) })).max(40),
  })).max(10),
})

export function isPremierLeaguePayload(value?: { id?: number; code?: string }) {
  return !!value && (value.id === 2021 || value.code === 'PL') && (value.id == null || value.id === 2021) && (value.code == null || value.code === 'PL')
}
