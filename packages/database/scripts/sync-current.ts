import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { env, getFootballDataEnv } from '@app/config'
import { refreshCurrentTeamProfiles } from './team-profile-sync'
import { footballDataCompetition, footballDataMatches, footballDataStandings, footballDataTeamList, isPremierLeaguePayload } from '../src/football-data-payload'
import { createPrismaClient } from '../src/create-client'
import { type MatchStatus, type Winner, type Duration } from '@prisma/client'

const prisma = createPrismaClient(env.DATABASE_URL)
const { FOOTBALL_DATA_API_KEY, FOOTBALL_DATA_API_URL } = getFootballDataEnv()
const competitionCode = process.argv.find((arg) => arg.startsWith('--competition='))?.slice('--competition='.length).toUpperCase() ?? 'PL'
const seasonOption = process.argv.find((arg) => arg.startsWith('--season='))?.slice('--season='.length)
const requestedYear = seasonOption === undefined ? undefined : Number(seasonOption)
const statusMap: Record<string, MatchStatus> = {
  SCHEDULED: 'SCHEDULED', TIMED: 'TIMED', IN_PLAY: 'IN_PLAY', PAUSED: 'PAUSED',
  FINISHED: 'FINISHED', POSTPONED: 'POSTPONED', CANCELLED: 'CANCELLED', SUSPENDED: 'SUSPENDED',
}

async function fetchApi<T>(endpoint: string): Promise<T> {
  const response = await fetch(`${FOOTBALL_DATA_API_URL}${endpoint}`, {
    headers: { 'X-Auth-Token': FOOTBALL_DATA_API_KEY },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error(`${endpoint}: HTTP ${response.status}`)
  return response.json()
}

function winner(value: string | null | undefined): Winner | null {
  return value === 'HOME_TEAM' ? 'HOME' : value === 'AWAY_TEAM' ? 'AWAY' : value === 'DRAW' ? 'DRAW' : null
}

function duration(value: string | null | undefined): Duration | null {
  return value === 'REGULAR' ? 'REGULAR' : value === 'EXTRA_TIME' ? 'EXTRA_TIME' : value === 'PENALTY_SHOOTOUT' ? 'PENALTY' : null
}

async function syncCurrentSeason() {
  if (competitionCode !== 'PL') throw new Error('Only Premier League (PL) is supported')
  const path = `/competitions/${competitionCode}`
  const competition = footballDataCompetition.parse(await fetchApi<unknown>(path))
  if (!isPremierLeaguePayload(competition) || competition.id !== 2021 || competition.name !== 'Premier League') {
    throw new Error('Provider returned a different competition')
  }
  const currentYear = competition.currentSeason?.startDate.slice(0, 4)
  if (requestedYear !== undefined && (!Number.isInteger(requestedYear) || requestedYear < 1992)) {
    throw new Error('Use a four-digit season start year')
  }
  const sourceSeason = requestedYear === undefined || String(requestedYear) === currentYear
    ? competition.currentSeason
    : competition.seasons?.find((item) => item.startDate.slice(0, 4) === String(requestedYear))
  if (!sourceSeason) throw new Error(`No current season returned for ${competitionCode}`)
  const startDate = new Date(sourceSeason.startDate)
  const endDate = new Date(sourceSeason.endDate)
  const year = startDate.getUTCFullYear()
  if (!Number.isFinite(year) || !(endDate >= startDate)) throw new Error('Invalid provider season dates')

  const standingsFetchStartedAt = new Date()
  const teamFetchStartedAt = new Date()
  const [teams, matches, upstreamStandings] = await Promise.all([
    fetchApi<unknown>(`${path}/teams?season=${year}`).then(data => footballDataTeamList.parse(data)),
    fetchApi<unknown>(`${path}/matches?season=${year}`)
      .then(result => ({ ...footballDataMatches.parse(result), fetchedAt: new Date() })),
    fetchApi<unknown>(`${path}/standings?season=${year}`).then(data => footballDataStandings.parse(data))
      .catch((error: Error) => {
        console.warn(`Standings import skipped (${error.message})`)
        return null
      }),
  ])
  if (!teams.teams?.length || !matches.matches?.length) throw new Error('Provider returned no teams or fixtures')
  const validSeason = (season?: { startDate: string; endDate: string }) =>
    season?.startDate === sourceSeason.startDate && season.endDate === sourceSeason.endDate
  if (!isPremierLeaguePayload(teams.competition) || !validSeason(teams.season) || !isPremierLeaguePayload(matches.competition) ||
    matches.matches.some(match => !validSeason(match.season)) || new Set(teams.teams.map(team => team.id)).size !== teams.teams.length ||
    new Set(matches.matches.map(match => match.id)).size !== matches.matches.length) {
    throw new Error('Provider returned an unexpected league, season or duplicate entity')
  }
  const standings = upstreamStandings && isPremierLeaguePayload(upstreamStandings.competition) && validSeason(upstreamStandings.season) ? upstreamStandings : null
  const leagueData = { name: competition.name, country: 'England', emblem: competition.emblem }
  const existingLeague = await prisma.league.findUnique({ where: { id: competition.id } })
    ?? await prisma.league.findUnique({ where: { name: competition.name } })
  const league = existingLeague
    ? await prisma.league.update({ where: { id: existingLeague.id }, data: leagueData })
    : await prisma.league.create({ data: { id: competition.id, ...leagueData } })
  const season = await prisma.season.upsert({
    where: { leagueId_year: { leagueId: league.id, year } },
    update: { startDate, endDate },
    create: { leagueId: league.id, year, startDate, endDate },
  })

  const teamIds = new Set<number>()
  for (const item of teams.teams) {
    const data = { name: item.name, shortName: item.shortName || item.tla || item.name,
      crest: item.crest, founded: item.founded, venue: item.venue }
    await prisma.team.upsert({ where: { id: item.id }, update: {}, create: { id: item.id, ...data } })
    teamIds.add(item.id)
  }

  await prisma.teamSeason.createMany({
    data: [...teamIds].map((teamId) => ({ teamId, seasonId: season.id })),
    skipDuplicates: true,
  })
  const importingCurrentSeason = String(year) === currentYear
  const squadLinks = importingCurrentSeason ? await refreshCurrentTeamProfiles(prisma, teams.teams, teamFetchStartedAt, true) : 0
  const seasonEndGrace = +endDate + 30 * 86_400_000
  const fixtures = matches.matches.flatMap((item) => {
    const home = item.homeTeam?.id
    const away = item.awayTeam?.id
    const kickoff = new Date(item.utcDate)
    const status = statusMap[item.status]
    if (!Number.isSafeInteger(item.id) || item.id <= 0 || !teamIds.has(home) || !teamIds.has(away) ||
        !Number.isFinite(+kickoff) || kickoff < startDate || +kickoff >= seasonEndGrace || !status) return []
    const dateUpdated = item.lastUpdated ? new Date(item.lastUpdated) : null
    if (!dateUpdated || !Number.isFinite(dateUpdated.getTime())) return []
    if (status === 'FINISHED' && (item.score?.fullTime?.home == null || item.score?.fullTime?.away == null)) return []
    return [{
      id: item.id, home, away, status, kickoff: kickoff.toISOString(),
      matchday: item.matchday ?? null, stage: item.stage ?? null, minute: item.minute ?? null,
      updated: dateUpdated.toISOString(),
      payload: item,
      score_id: randomUUID(), home_goals: item.score?.fullTime?.home ?? null, away_goals: item.score?.fullTime?.away ?? null,
      home_half: item.score?.halfTime?.home ?? null, away_half: item.score?.halfTime?.away ?? null,
      winner: winner(item.score?.winner), duration: duration(item.score?.duration),
    }]
  }).sort((a, b) => a.id - b.id)
  if (!fixtures.length) throw new Error('No valid fixtures returned by the provider')
  let matchCount = 0
  for (let index = 0; index < fixtures.length; index += 75) {
    const batch = fixtures.slice(index, index + 75)
    matchCount += await prisma.$transaction(async (tx) => {
      const updated = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "matches" (id, "utcDate", status, matchday, stage, minute, "lastUpdated", "providerUpdatedAt", "providerFetchedAt", "homeTeamId",
          "awayTeamId", "leagueId", "seasonId", "rawData", "updatedAt")
        SELECT item.id, item.kickoff AT TIME ZONE 'UTC', item.status, item.matchday, item.stage, item.minute,
          now() AT TIME ZONE 'UTC', item.updated, ${matches.fetchedAt}, item.home, item.away, ${league.id}, ${season.id}, item.payload, now()
        FROM jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) AS item(
          id integer, kickoff timestamptz, status "MatchStatus", matchday integer, stage text, minute integer,
          updated timestamptz, home integer, away integer, payload jsonb
        )
        ORDER BY item.id
        ON CONFLICT (id) DO UPDATE SET
          "utcDate" = EXCLUDED."utcDate", status = EXCLUDED.status, matchday = EXCLUDED.matchday,
          stage = EXCLUDED.stage, minute = EXCLUDED.minute,
          "lastUpdated" = CASE WHEN ROW("matches"."utcDate", "matches".status, "matches".minute)
            IS DISTINCT FROM ROW(EXCLUDED."utcDate", EXCLUDED.status, EXCLUDED.minute)
            THEN EXCLUDED."lastUpdated" ELSE "matches"."lastUpdated" END,
          "providerUpdatedAt" = EXCLUDED."providerUpdatedAt",
          "providerFetchedAt" = GREATEST("matches"."providerFetchedAt", EXCLUDED."providerFetchedAt"),
          "homeTeamId" = EXCLUDED."homeTeamId", "awayTeamId" = EXCLUDED."awayTeamId",
          "leagueId" = EXCLUDED."leagueId", "seasonId" = EXCLUDED."seasonId", "updatedAt" = EXCLUDED."updatedAt",
          "rawData" = (CASE WHEN jsonb_typeof("matches"."rawData") = 'object' THEN "matches"."rawData" ELSE '{}'::jsonb END) || EXCLUDED."rawData"
        WHERE ROW("matches"."homeTeamId", "matches"."awayTeamId", "matches"."leagueId", "matches"."seasonId")
          IS NOT DISTINCT FROM ROW(EXCLUDED."homeTeamId", EXCLUDED."awayTeamId", EXCLUDED."leagueId", EXCLUDED."seasonId")
          AND ("matches"."providerUpdatedAt" IS NULL OR EXCLUDED."providerUpdatedAt" > "matches"."providerUpdatedAt")
          AND ("matches".status <> 'FINISHED' OR EXCLUDED.status NOT IN ('SCHEDULED', 'TIMED', 'IN_PLAY', 'PAUSED')
            OR EXCLUDED."utcDate" > "matches"."utcDate")
        RETURNING id
      `
      const updatedIds = new Set(updated.map(({ id }) => id))
      const scoreless = batch.filter((item) => updatedIds.has(item.id) &&
        ['SCHEDULED', 'TIMED', 'POSTPONED'].includes(item.status) && item.home_goals === null && item.away_goals === null)
      if (scoreless.length) await tx.matchScore.deleteMany({ where: { matchId: { in: scoreless.map(({ id }) => id) } } })
      await tx.$executeRaw`
        UPDATE matches AS saved SET "providerFetchedAt" = ${matches.fetchedAt}, "updatedAt" = CURRENT_TIMESTAMP
        FROM jsonb_to_recordset(${JSON.stringify(batch.map(({ id, home, away }) => ({ id, home, away })))}::jsonb) AS entry(id int, home int, away int)
        WHERE saved.id = entry.id AND saved."homeTeamId" = entry.home AND saved."awayTeamId" = entry.away
          AND saved."leagueId" = ${league.id} AND saved."seasonId" = ${season.id}
          AND (saved."providerFetchedAt" IS NULL OR saved."providerFetchedAt" < ${matches.fetchedAt})
      `
      const scores = batch.filter((fixture) => updatedIds.has(fixture.id) && fixture.home_goals !== null && fixture.away_goals !== null)
      if (scores.length) await tx.$executeRaw`
        INSERT INTO "match_scores" (id, "matchId", "homeTeamGoals", "awayTeamGoals", "homeTeamGoalsHT", "awayTeamGoalsHT", winner, duration)
        SELECT item.score_id, item.id, item.home_goals, item.away_goals, item.home_half, item.away_half, item.winner, item.duration
        FROM jsonb_to_recordset(${JSON.stringify(scores)}::jsonb) AS item(
          score_id text, id integer, home_goals integer, away_goals integer, home_half integer, away_half integer,
          winner "Winner", duration "Duration"
        )
        ORDER BY item.id
        ON CONFLICT ("matchId") DO UPDATE SET
          "homeTeamGoals" = EXCLUDED."homeTeamGoals", "awayTeamGoals" = EXCLUDED."awayTeamGoals",
          "homeTeamGoalsHT" = EXCLUDED."homeTeamGoalsHT", "awayTeamGoalsHT" = EXCLUDED."awayTeamGoalsHT",
          winner = EXCLUDED.winner, duration = EXCLUDED.duration
      `
      return updated.length
    }, { maxWait: 10000, timeout: 30000 })
    console.log(`Checked ${Math.min(index + batch.length, fixtures.length)}/${fixtures.length} fixtures`)
  }
  const skippedMatches = matches.matches.length - matchCount

  const table = standings?.standings?.filter((entry) => entry.type === 'TOTAL' && Array.isArray(entry.table)).flatMap((entry) =>
    entry.table.filter((row) => teamIds.has(row.team.id)).map((row) => ({
      seasonId: season.id, teamId: row.team.id, type: 'TOTAL' as const, group: entry.group ?? null,
      position: row.position, playedGames: row.playedGames, wins: row.won, draws: row.draw, losses: row.lost,
      points: row.points, goalsFor: row.goalsFor, goalsAgainst: row.goalsAgainst, goalDifference: row.goalDifference,
    })),
  ) ?? []
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(1725306, ${league.id}::integer)`
    if (importingCurrentSeason) {
      await tx.season.updateMany({ where: { leagueId: league.id, id: { not: season.id }, isCurrent: true }, data: { isCurrent: false } })
      await tx.season.update({ where: { id: season.id }, data: { isCurrent: true } })
    }
    if (table.length) {
      const accepted = await tx.season.updateMany({
        where: { id: season.id, OR: [{ standingsFetchedAt: null }, { standingsFetchedAt: { lt: standingsFetchStartedAt } }] },
        data: { standingsFetchedAt: standingsFetchStartedAt },
      })
      if (accepted.count) {
        await tx.standing.deleteMany({ where: { seasonId: season.id, type: 'TOTAL' } })
        await tx.standing.createMany({ data: table })
      }
    } else if (process.argv.includes('--require-standings')) {
      throw new Error(`No standings received for ${competitionCode} ${year}`)
    }
  }, { maxWait: 10000, timeout: 30000 })
  console.log(`Synced ${competitionCode} season ${year}: ${matchCount} fixtures processed, ${skippedMatches} skipped, ${table.length} standings rows imported, ${squadLinks} new squad memberships.`)
}

syncCurrentSeason()
  .catch((error) => { console.error(error); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
