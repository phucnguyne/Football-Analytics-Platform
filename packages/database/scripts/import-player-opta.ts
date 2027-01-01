import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Prisma } from '@prisma/client'
import { createPrismaClient } from '../src/create-client'
import { matchFixture, sameTeam } from '../src/match-coverage'
import { optaPlayerMetrics } from '../src/opta-player-metrics'
import { parsePlayerCsv, playerByNameAndBirthDate, providerNumber, uniqueMatch } from './player-import-identity'

const db = createPrismaClient()
const directory = process.argv.find((arg) => arg.startsWith('--data='))?.slice(7)
const write = process.argv.includes('--write')

function readMetrics(row: Record<string, string>) {
  return Object.fromEntries(Object.entries(optaPlayerMetrics).flatMap(([key, column]) => {
    const raw = row[column]
    const max = key === 'passCompletion' || key === 'savePercentage' ? 100 : Infinity
    const value = key === 'goalsPrevented' && raw?.trim() ? Number(raw) : providerNumber(raw, { max })
    return value !== null && Number.isFinite(value) ? [[key, value]] : []
  }))
}

async function run() {
  if (!directory) throw new Error('Use --data=/path/to/pl-catalogue/data/2026-27 and optionally --write')
  const read = (file: string) => readFileSync(join(directory, file), 'utf8')
  const manifest = JSON.parse(read('manifest.json'))
  const year = Number(typeof manifest.season === 'string' && manifest.season.match(/^(\d{4})-\d{2}$/)?.[1])
  const timestamp = typeof manifest.exported_at === 'string' ? manifest.exported_at : ''
  const exportedAt = new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(timestamp) ? timestamp : `${timestamp}Z`)
  if (!year || !Number.isFinite(+exportedAt) || !Array.isArray(manifest.sources) || !manifest.sources.includes('opta')) {
    throw new Error('Expected a pl-catalogue season manifest with Opta data and an export timestamp')
  }

  const people = parsePlayerCsv(read('players.csv'), 'players.csv', ['player_id', 'team', 'date_of_birth', 'opta_apps', 'opta_mins_played'])
  const fixtures = parsePlayerCsv(read('fixtures.csv'), 'fixtures.csv',
    ['fixture_id', 'kickoff_time', 'home_team', 'away_team', 'home_score', 'away_score', 'finished'])
  const appearances = parsePlayerCsv(read('gws/merged_gw.csv'), 'gws/merged_gw.csv', ['element', 'minutes', 'fixture_id', 'was_home'])
  const season = await db.season.findFirst({ where: { league: { name: 'Premier League' }, year }, select: { id: true } })
  if (!season) throw new Error(`Import the Premier League fixtures for ${year} first`)

  const [matches, roster] = await Promise.all([
    db.match.findMany({
      where: { seasonId: season.id, status: 'FINISHED', score: { isNot: null }, utcDate: { lte: exportedAt } },
      select: {
        id: true, utcDate: true, score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
        homeTeam: { select: { id: true, name: true, shortName: true } },
        awayTeam: { select: { id: true, name: true, shortName: true } },
      },
    }),
    db.player.findMany({
      where: { dateOfBirth: { not: null }, teams: { some: { team: { seasons: { some: { seasonId: season.id } } } } } },
      select: { id: true, name: true, dateOfBirth: true, teams: { select: { teamId: true, from: true, to: true } } },
    }),
  ])
  const linkedFixtures = new Map(fixtures.flatMap((fixture) => {
    const count = (value: string) => providerNumber(value, { integer: true })
    const home = count(fixture.home_score)
    const away = count(fixture.away_score)
    if (fixture.finished !== '1' || home === null || away === null) return []
    const match = uniqueMatch(matches, (match) => matchFixture(match, {
      date: fixture.kickoff_time, home: fixture.home_team, away: fixture.away_team, score: { home, away },
    }))
    return match ? [[fixture.fixture_id, match] as const] : []
  }))
  const byPlayer = new Map<string, typeof appearances>()
  for (const row of appearances) {
    if (!(Number(row.minutes) > 0)) continue
    const group = byPlayer.get(row.element) ?? []
    group.push(row)
    byPlayer.set(row.element, group)
  }

  const snapshots = new Map<number, Prisma.PlayerOptaSeasonCreateManyInput>()
  const ambiguous = new Set<number>()
  for (const person of people) {
    const matchesPlayed = providerNumber(person.opta_apps, { integer: true })
    const minutesPlayed = providerNumber(person.opta_mins_played, { integer: true })
    if (!matchesPlayed || !minutesPlayed || minutesPlayed > matchesPlayed * 130) continue
    const played = byPlayer.get(person.player_id) ?? []
    if (played.length !== matchesPlayed || new Set(played.map(({ fixture_id }) => fixture_id)).size !== matchesPlayed) continue
    const covered = played.flatMap(({ fixture_id, was_home }) => {
      const match = linkedFixtures.get(fixture_id)
      if (!match || (was_home !== '1' && was_home !== '0')) return []
      return [{ team: was_home === '1' ? match.homeTeam : match.awayTeam, date: match.utcDate }]
    })
    const team = covered[0]?.team
    if (!team || covered.length !== matchesPlayed || !sameTeam(person.team, team) || covered.some(({ team: club }) => club.id !== team.id)) continue
    const local = playerByNameAndBirthDate(roster, person.date_of_birth || person.dob_tm, [
      person.web_name, person.full_name, person.known_name, person.tm_name, `${person.first_name} ${person.second_name}`,
    ])
    if (!local || !covered.every(({ date }) => local.teams.some((membership) => membership.teamId === team.id &&
      (!membership.from || membership.from <= date) && (!membership.to || membership.to >= date)))) continue
    const metrics = readMetrics(person)
    if (!Object.keys(metrics).length) continue
    if (snapshots.has(local.id)) ambiguous.add(local.id)
    snapshots.set(local.id, { playerId: local.id, teamId: team.id, seasonId: season.id, exportedAt, matchesPlayed, minutesPlayed, metrics })
  }
  for (const id of ambiguous) snapshots.delete(id)
  if (!snapshots.size) throw new Error('No Opta rows matched verified local players and fixtures')

  if (write) {
    const values = [...snapshots.values()].map((row) => Prisma.sql`(${row.playerId}, ${row.teamId}, ${row.seasonId},
      ${exportedAt}, ${row.matchesPlayed}, ${row.minutesPlayed}, ${JSON.stringify(row.metrics)}::jsonb)`)
    await db.$executeRaw`
      INSERT INTO "opta_player_seasons" ("playerId", "teamId", "seasonId", "exportedAt", "matchesPlayed", "minutesPlayed", "metrics")
      VALUES ${Prisma.join(values)}
      ON CONFLICT ("playerId", "teamId", "seasonId") DO UPDATE SET
        "exportedAt" = EXCLUDED."exportedAt", "matchesPlayed" = EXCLUDED."matchesPlayed",
        "minutesPlayed" = EXCLUDED."minutesPlayed", "metrics" = EXCLUDED."metrics"
      WHERE "opta_player_seasons"."exportedAt" <= EXCLUDED."exportedAt"
    `
  }
  console.log(JSON.stringify({ season: year, exportedAt, verifiedFixtures: linkedFixtures.size, players: snapshots.size, write }))
}

void run().catch((error: Error) => {
  console.error(error.message)
  process.exitCode = 1
}).finally(() => db.$disconnect())
