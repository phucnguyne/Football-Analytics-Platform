import { readFileSync } from 'node:fs'
import { createPrismaClient } from '../src/create-client'
import { type Prisma } from '@prisma/client'
import { nameKey, parsePlayerCsv, playerByNameAndBirthDate, providerNumber, teamKey, uniqueMatch } from './player-import-identity'
import { fixtureFingerprint, readMatchCoverage, type CoverageFixture, type CoverageShot } from '../src/match-coverage'
import { saveMatchCoverage } from '../src/save-match-coverage'

const arg = (key: string) => process.argv.find((value) => value.startsWith(`--${key}=`))?.slice(key.length + 3)
const source = arg('source')
const write = process.argv.includes('--write')
const onlyPlayer = arg('player')
const matchShotMaps = process.argv.includes('--match-shot-maps')
const db = createPrismaClient()
type Point = Prisma.PlayerPitchPointCreateManyInput

function input(key: string) {
  const path = arg(key)
  if (!path) throw new Error(`Missing --${key}=PATH`)
  return readFileSync(path, 'utf8')
}

function csv(key: string, required: string[]) {
  return parsePlayerCsv(input(key), `--${key}`, required)
}

function roster() {
  return db.player.findMany({
    where: { dateOfBirth: { not: null }, ...(onlyPlayer ? { id: Number(onlyPlayer) } : {}) },
    select: { id: true, name: true, dateOfBirth: true },
  })
}

async function wyscout() {
  const players = await roster()
  const externalPlayers: { wyId: number; birthDate: string; shortName?: string; firstName?: string; lastName?: string }[] =
    JSON.parse(input('players'))
  const externalMatches: { wyId: number; dateutc: string; competitionId: number }[] = JSON.parse(input('fixtures'))
  const events: { id: number; playerId: number; matchId: number; matchPeriod: string; eventName: string; positions?: { x: number; y: number }[] }[] =
    JSON.parse(input('events'))

  const ids = new Map(externalPlayers.flatMap((player) => {
    const local = playerByNameAndBirthDate(players, player.birthDate, [player.shortName, `${player.firstName ?? ''} ${player.lastName ?? ''}`])
    return local ? [[player.wyId, local.id] as const] : []
  }))
  const premierLeagueMatches = externalMatches.filter(match => match.competitionId === 364)
  if (!premierLeagueMatches.length) throw new Error('The Wyscout fixture file contains no verified Premier League matches (364)')
  const matches = new Map(premierLeagueMatches.flatMap((match) => {
    const date = new Date(`${match.dateutc.replace(' ', 'T')}Z`)
    return Number.isFinite(+date) && date >= new Date('2017-07-01') && date < new Date('2018-07-01')
      ? [[match.wyId, date] as const] : []
  }))
  const points: Point[] = []
  for (const event of events) {
    const playerId = ids.get(event.playerId)
    const date = matches.get(event.matchId)
    if (!playerId || !date || !['1H', '2H'].includes(event.matchPeriod) ||
        !['Pass', 'Shot', 'Duel', 'Free Kick', 'Others on the ball'].includes(event.eventName)) continue
    const x = providerNumber(event.positions?.[0]?.x, { max: 100 })
    const y = providerNumber(event.positions?.[0]?.y, { max: 100 })
    if (x === null || y === null) continue
    points.push({
      source: 'WYSCOUT_OPEN_DATA', externalId: String(event.id), externalMatchId: String(event.matchId),
      playerId, season: 2017, date, x, y,
    })
  }
  return points
}

async function shots() {
  const year = Number(arg('season'))
  if (!Number.isInteger(year) || year < 1992) throw new Error('Specify --season=YYYY')
  const people = csv('players', ['player_id', 'date_of_birth', 'web_name', 'first_name', 'second_name'])
  const fixtures = csv('fixtures', ['fixture_id', 'home_team', 'away_team', 'kickoff_time',
    ...(matchShotMaps ? ['finished', 'home_score', 'away_score', 'us_match_id'] : [])])
  const form = csv('appearances', ['fixture_id', 'element', 'was_home', 'minutes'])
  const attempts = csv('events', ['shot_id', 'fixture_id', 'h_a', 'player', 'x', 'y', 'xg',
    ...(matchShotMaps ? ['us_match_id', 'minute', 'result'] : [])])
  const [players, matches] = await Promise.all([
    roster(),
    db.match.findMany({
      where: { league: { name: 'Premier League' }, status: 'FINISHED', season: { year } },
      select: { id: true, utcDate: true, rawData: true,
        score: { select: { homeTeamGoals: true, awayTeamGoals: true } },
        homeTeam: { select: { id: true, name: true, shortName: true } },
        awayTeam: { select: { id: true, name: true, shortName: true } } },
    }),
  ])
  const matchesByFixture = new Map(fixtures.flatMap((fixture) => {
    const equalClub = (external: string, club: { name: string; shortName: string }) =>
      [club.name, club.shortName].some((name) => teamKey(external) === teamKey(name))
    const home = providerNumber(fixture.home_score, { integer: true })
    const away = providerNumber(fixture.away_score, { integer: true })
    const match = uniqueMatch(matches, (candidate) => equalClub(fixture.home_team, candidate.homeTeam) &&
      equalClub(fixture.away_team, candidate.awayTeam) &&
      (!matchShotMaps || (fixture.finished === '1' && home !== null && away !== null &&
        candidate.score?.homeTeamGoals === home && candidate.score.awayTeamGoals === away)) &&
      Math.abs(Date.parse(fixture.kickoff_time) - candidate.utcDate.getTime()) <= 30 * 60_000)
    return match ? [[fixture.fixture_id, { match, providerMatchId: fixture.us_match_id }] as const] : []
  }))
  const byId = new Map(people.map((person) => [person.player_id, {
    local: playerByNameAndBirthDate(players, person.date_of_birth || person.dob_tm, [
      person.web_name, person.full_name, person.known_name, `${person.first_name} ${person.second_name}`,
    ]),
    names: [person.web_name, person.full_name, person.known_name, person.second_name,
      `${person.first_name} ${person.second_name}`].map(nameKey).filter(Boolean),
  }]))
  const appearances = new Map<string, NonNullable<ReturnType<typeof byId.get>>[]>()
  for (const row of form) {
    if (!(Number(row.minutes) > 0) || !['0', '1'].includes(row.was_home)) continue
    const person = byId.get(row.element)
    if (!person) continue
    const groupKey = `${row.fixture_id}:${row.was_home === '1' ? 'h' : 'a'}`
    const group = appearances.get(groupKey) ?? []
    group.push(person)
    appearances.set(groupKey, group)
  }
  const shotMaps = new Map<number, { match: CoverageFixture & { rawData: unknown }; shots: Map<string, CoverageShot> }>()
  const points = attempts.flatMap((attempt): Point[] => {
    const linked = matchesByFixture.get(attempt.fixture_id)
    if (!linked || !attempt.shot_id || !['h', 'a'].includes(attempt.h_a)) return []
    const { match, providerMatchId } = linked
    if (matchShotMaps && (!providerMatchId || attempt.us_match_id !== providerMatchId)) return []
    const candidates = appearances.get(`${attempt.fixture_id}:${attempt.h_a}`) ?? []
    const player = uniqueMatch(candidates, ({ names }) => names.includes(nameKey(attempt.player)))?.local
    const x = providerNumber(attempt.x, { max: 1 })
    const y = providerNumber(attempt.y, { max: 1 })
    if (x === null || y === null) return []
    const xG = providerNumber(attempt.xg, { max: 1 })
    if (matchShotMaps) {
      const minute = providerNumber(attempt.minute, { integer: true, max: 130 })
      const name = attempt.player?.trim()
      const outcome = attempt.result?.trim()
      if (minute !== null && name && outcome) {
        const current = shotMaps.get(match.id) ?? { match, shots: new Map<string, CoverageShot>() }
        current.shots.set(attempt.shot_id, {
          id: attempt.shot_id, teamId: (attempt.h_a === 'h' ? match.homeTeam : match.awayTeam).id,
          player: name, playerId: player?.id ?? null, minute, x: x * 100, y: y * 100, xG, outcome,
        })
        shotMaps.set(match.id, current)
      }
    }
    if (!player) return []
    return [{
      source: 'UNDERSTAT_SHOTS', externalId: attempt.shot_id, externalMatchId: String(match.id),
      playerId: player.id, season: year, date: match.utcDate, x: x * 100, y: y * 100,
      xG,
    }]
  })
  return { points, shotMaps }
}

async function run() {
  if (!['wyscout', 'shots'].includes(source ?? '')) throw new Error('Use --source=wyscout|shots with input file paths')
  if (onlyPlayer && (!Number.isSafeInteger(Number(onlyPlayer)) || Number(onlyPlayer) <= 0)) throw new Error('Invalid --player=ID')
  if (matchShotMaps && (source !== 'shots' || onlyPlayer)) throw new Error('--match-shot-maps requires a complete shots file without --player')
  const shotData = source === 'shots' ? await shots() : undefined
  const points = shotData?.points ?? await wyscout()
  let added = 0
  let savedShotMaps = 0
  if (write) {
    for (let start = 0; start < points.length; start += 500) {
      const result = await db.playerPitchPoint.createMany({ data: points.slice(start, start + 500), skipDuplicates: true })
      added += result.count
    }
    for (const { match, shots } of shotData?.shotMaps.values() ?? []) {
      const fingerprint = fixtureFingerprint(match)
      const existing = readMatchCoverage(match.rawData).shots
      if (existing?.fingerprint === fingerprint && (existing.source === 'soccer-data-shots' || existing.values.length > shots.size)) continue
      savedShotMaps += await saveMatchCoverage(db, match, {
        shots: { source: 'understat-shots', fingerprint, values: [...shots.values()] },
      })
    }
  }
  console.log(JSON.stringify({
    source, mode: write ? 'write' : 'dry-run', points: points.length, added,
    players: new Set(points.map((point) => point.playerId)).size,
    matches: new Set(points.map((point) => point.externalMatchId)).size,
    matchShotMaps: shotData?.shotMaps.size ?? 0, savedShotMaps,
  }))
}

void run().catch((error: Error) => {
  console.error(error.message)
  process.exitCode = 1
}).finally(() => db.$disconnect())
