import 'server-only'
import { unstable_cache } from 'next/cache'
import { env } from '@/lib/env'
import { fetchProvider } from '@/lib/provider-timing'
import { shareInFlight } from '@/lib/in-flight'
import { teamKey } from '@app/database/src/match-coverage'
import { normalizePlayerSearchName } from '@/lib/search'
import { apiFootballStadium } from '@/lib/stadium-image'
import type { ProviderCoach } from '@/lib/coach-profile'

type ApiFootballResponse<T> = { response?: T[] }
const pendingProviderRequests = new Map<string, Promise<unknown[]>>()

const apiFootballLeagues = new Map([
  ['PL', 39], ['BL1', 78], ['SA', 135], ['PD', 140], ['FL1', 61],
  ['PPL', 94], ['ELC', 40], ['DED', 88], ['CL', 2], ['WC', 1],
])

const leagueCountries = new Map([
  [39, 'England'], [40, 'England'], [78, 'Germany'], [135, 'Italy'],
  [140, 'Spain'], [61, 'France'], [94, 'Portugal'], [88, 'Netherlands'],
])

export function getApiFootballLeagueId(competition: string) {
  return competition === 'PL' ? env.API_FOOTBALL_LEAGUE_ID ?? 39 : apiFootballLeagues.get(competition)
}

function parseMap(value: string | undefined): Record<string, number> {
  if (!value) return {}
  try {
    const parsed: unknown = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, number] => typeof entry[1] === 'number')
    )
  } catch {
    return {}
  }
}

export function isApiFootballConfigured(): boolean {
  return Boolean(env.API_FOOTBALL_API_KEY)
}

export function getApiFootballFixtureId(localMatchId: number, rawData?: unknown): number | null {
  const raw = rawData && typeof rawData === 'object' && !Array.isArray(rawData)
    ? rawData as Record<string, unknown>
    : {}
  const fixture = raw.fixture && typeof raw.fixture === 'object' ? raw.fixture as Record<string, unknown> : {}
  const direct = [raw.apiFootballFixtureId, raw.fixtureId, fixture.id]
    .find((value): value is number => typeof value === 'number')
  return direct ?? parseMap(env.API_FOOTBALL_FIXTURE_MAP)[String(localMatchId)] ?? null
}

async function request<T>(
  path: string,
  params: Record<string, string | number | undefined>,
  revalidate = 60,
  signal?: AbortSignal,
): Promise<T[]> {
  if (!isApiFootballConfigured()) return []
  const url = new URL(path, `${env.API_FOOTBALL_API_URL}/`)
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined) url.searchParams.set(key, String(value))
  })
  const load = async () => {
    const response = await fetchProvider(url, {
      redirect: "error",
      headers: { 'x-apisports-key': env.API_FOOTBALL_API_KEY as string },
      next: { revalidate },
      signal: signal ?? AbortSignal.timeout(5000),
    })
    if (!response.ok) return []
    const body = await response.json() as ApiFootballResponse<unknown>
    return body.response ?? []
  }
  // Callers with their own abort signal retain independent cancellation.
  const rows = signal ? await load() : await shareInFlight(pendingProviderRequests, `${revalidate}:${url.href}`, load)
  return rows as T[]
}

interface ApiFootballFixture {
  fixture?: { id?: number; date?: string }
  league?: { name?: string }
  goals?: { home?: number | null; away?: number | null }
  teams?: {
    home?: { name?: string }
    away?: { name?: string }
  }
}

export function normalizeTeamName(name: string): string {
  return teamKey(name)
}

const getFixtureIndex = unstable_cache(async (date: string) => {
  const fixtures = await request<ApiFootballFixture>('fixtures', { date })
  if (!fixtures.length) throw new Error('No fixture list from API-Football')
  return fixtures.flatMap(({ fixture, teams, league, goals }) => {
    if (!fixture?.id || !fixture.date || !teams?.home?.name || !teams.away?.name) return []
    return [{
      id: fixture.id,
      date: fixture.date,
      league: league?.name,
      goals,
      home: normalizeTeamName(teams.home.name),
      away: normalizeTeamName(teams.away.name),
    }]
  })
}, ['api-football-fixture-index-v2'], { revalidate: 900 })

export async function resolveApiFootballFixtureId(input: {
  localMatchId: number
  apiFootballId?: number | null
  rawData?: unknown
  utcDate: Date
  homeTeamName: string
  awayTeamName: string
  homeTeamShortName?: string
  awayTeamShortName?: string
  score?: { homeTeamGoals: number; awayTeamGoals: number } | null
}): Promise<number | null> {
  const mapped = input.apiFootballId ?? getApiFootballFixtureId(input.localMatchId, input.rawData)
  if (mapped || !isApiFootballConfigured()) return mapped

  const fixtures = await getFixtureIndex(input.utcDate.toISOString().slice(0, 10)).catch(() => [])
  const home = [input.homeTeamName, input.homeTeamShortName].filter(Boolean).map((name) => normalizeTeamName(name!))
  const away = [input.awayTeamName, input.awayTeamShortName].filter(Boolean).map((name) => normalizeTeamName(name!))
  const matches = fixtures.filter((fixture) =>
    home.includes(fixture.home) && away.includes(fixture.away) &&
    Math.abs(Date.parse(fixture.date) - input.utcDate.getTime()) <= 3 * 60 * 60_000 &&
    (!input.score || (fixture.goals?.home === input.score.homeTeamGoals && fixture.goals.away === input.score.awayTeamGoals)),
  )
  return matches.length === 1 ? matches[0].id : null
}

interface ApiFootballFixturePlayer {
  player?: { id?: number }
  statistics?: {
    games?: { minutes?: number | null; rating?: string | null }
    goals?: { total?: number | null; assists?: number | null }
    passes?: { key?: number | null }
    tackles?: { total?: number | null }
  }[]
}

export async function getFixturePlayerPerformance(
  fixtureId: number,
  playerId: number,
  homeName: string,
  awayName: string,
) {
  const teams = await request<{ team?: { name?: string }; players?: ApiFootballFixturePlayer[] }>(
    'fixtures/players', { fixture: fixtureId }, 3600,
  )
  for (const team of teams) {
    const teamName = normalizeTeamName(team.team?.name ?? '')
    if (!teamName) continue
    const isHome = teamName === normalizeTeamName(homeName)
    if (!isHome && teamName !== normalizeTeamName(awayName)) continue
    const stats = team.players?.find((entry) => entry.player?.id === playerId)?.statistics?.[0]
    if (!stats) continue
    const minutes = numericValue(stats.games?.minutes)
    if (minutes === null || minutes <= 0) continue
    return {
      isHome, minutes, rating: numericValue(stats.games?.rating),
      goals: numericValue(stats.goals?.total), assists: numericValue(stats.goals?.assists),
      keyPasses: numericValue(stats.passes?.key), tackles: numericValue(stats.tackles?.total),
    }
  }
  return null
}

interface ApiFootballPlayerSeason {
  league?: { id?: number; name?: string; type?: string }
  team?: { id?: number }
  games?: {
    appearances?: number | null
    appearences?: number | null
    minutes?: number | null
    rating?: string | null
  }
  goals?: {
    total?: number | null
    assists?: number | null
    conceded?: number | null
    saves?: number | null
  }
  shots?: { total?: number | null }
  passes?: { accuracy?: number | string | null; total?: number | null }
  tackles?: { total?: number | null; interceptions?: number | null }
  dribbles?: { success?: number | null; attempts?: number | null }
}

interface ApiFootballPlayerRecord {
  player?: {
    id?: number
    name?: string
    age?: number | null
    nationality?: string | null
    photo?: string | null
  }
  statistics?: ApiFootballPlayerSeason[]
}

export interface ApiFootballSquadPlayer {
  id: number
  name: string
  position: string
  number: number | null
  photo: string | null
}

export interface PlayerSeasonMetrics {
  matchesPlayed: number | null
  minutesPlayed: number | null
  goals: number | null
  assists: number | null
  xG: number | null
  xA: number | null
  shotsPer90: number | null
  passCompletion: number | null
  progressivePasses: number | null
  tacklesPer90: number | null
  interceptions: number | null
  dribblesSuccess: number | null
  savesPer90: number | null
  savePercentage: number | null
  saves?: number | null
  goalsConceded?: number | null
  goalsConcededPer90?: number | null
  passesPer90?: number | null
  averageRating?: number | null
  tacklesTotal?: number | null
  interceptionsTotal?: number | null
  shotsTotal?: number | null
  shotsOnTarget?: number | null
  blocks?: number | null
  clearances?: number | null
  recoveries?: number | null
  touches?: number | null
  aerialDuelsWon?: number | null
  groundDuelsWon?: number | null
  passesTotal?: number | null
  passesCompleted?: number | null
  keyPassesPer90?: number | null
  goalsPer90?: number | null
  assistsPer90?: number | null
  metricMatches?: Record<string, number>
  season?: number
  competition?: string
}

function numericValue(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizePlayerName(value: string): string[] {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.']/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

export function apiFootballPlayerNameMatches(
  providerName: string,
  requestedName: string,
): boolean {
  const providerTokens = normalizePlayerName(providerName)
  const requestedTokens = normalizePlayerName(requestedName)
  if (!providerTokens.length || !requestedTokens.length) return false
  if (providerTokens.join('') === requestedTokens.join('')) return true

  const providerLastName = providerTokens.at(-1)
  const requestedLastName = requestedTokens.at(-1)
  if (providerLastName !== requestedLastName) return false

  const providerFirst = providerTokens[0]
  const requestedFirst = requestedTokens[0]
  if (providerFirst.length === 1) return providerFirst === requestedFirst[0]
  if (requestedFirst.length === 1) return requestedFirst === providerFirst[0]
  return providerTokens.length === 1 && requestedTokens.includes(providerFirst)
}

interface ApiFootballTeam {
  team?: { id?: number; name?: string; country?: string }
  venue?: { name?: string; image?: string }
}

async function getApiFootballLeagueTeam(
  teamName: string,
  season: number,
  signal?: AbortSignal,
  leagueId = env.API_FOOTBALL_LEAGUE_ID,
) {
  if (!leagueId) return undefined
  const teams = await request<ApiFootballTeam>('teams', {
    league: leagueId,
    season,
  }, 86400, signal)
  const targetName = normalizeTeamName(teamName)
  return teams.find((entry) =>
    entry.team?.id && normalizeTeamName(entry.team.name ?? '') === targetName,
  )
}

export async function getApiFootballTeamAndSquad(
  teamName: string,
  signal?: AbortSignal,
  leagueId = env.API_FOOTBALL_LEAGUE_ID,
  coach?: { name: string; dateOfBirth?: string | null } | null,
) {
  if (!isApiFootballConfigured()) return null

  // The squad endpoint has no season restriction. Resolve the club by name
  // first so a subscription's limits on historical/active seasons do not
  // prevent access to the roster.
  const searchName = teamName.replace(/\b(?:football club|afc|fc|cf)\b/gi, '').trim()
  const candidates = await request<ApiFootballTeam>('teams', {
    search: searchName,
  }, 86400, signal)
  const target = normalizeTeamName(teamName)
  const exact = candidates.filter(({ team }) => team?.name && normalizeTeamName(team.name) === target)
  const country = leagueId ? leagueCountries.get(leagueId) : undefined
  const domestic = country ? exact.filter(({ team }) => team?.country === country) : []
  const season = apiFootballSeasonYear()
  const candidate = domestic.length === 1 ? domestic[0] : exact.length === 1 ? exact[0] : undefined
  const match = candidate?.team?.id ? candidate
    : await getApiFootballLeagueTeam(teamName, season, signal, leagueId)
    ?? await getApiFootballLeagueTeam(teamName, season - 1, signal, leagueId)
  const apiTeamId = match?.team?.id
  if (!apiTeamId) return null
  const venue = match.venue
  const stadium = venue?.name && venue.image
    ? apiFootballStadium({ name: venue.name, image: venue.image })
    : undefined

  const [squads, coachDetails] = await Promise.all([request<{
    team?: { id?: number }
    players?: {
      id?: number
      name?: string
      position?: string
      number?: number | null
      photo?: string | null
    }[]
  }>('players/squads', { team: apiTeamId }, 86400, signal).catch(() => []),
  coach !== undefined ? getVerifiedCoachDetails(apiTeamId, coach, signal).catch(() => null) : null])
  const squad = squads.find((entry) => String(entry.team?.id) === String(apiTeamId))
  const players = (squad?.players ?? []).flatMap((player) =>
    player.id && player.name
      ? [{
          id: player.id,
          name: player.name,
          position: player.position ?? '',
          number: player.number ?? null,
          photo: player.photo ?? null,
        }]
      : [],
  )
  return { players: players.length ? players : null, stadium, ...(coachDetails && { coach: coachDetails }) }
}

async function getVerifiedCoachDetails(teamId: number, coach: { name: string; dateOfBirth?: string | null } | null, signal?: AbortSignal): Promise<ProviderCoach | null> {
  const rows = await request<{
    id?: number; name?: string; firstname?: string; lastname?: string; photo?: string;
    birth?: { date?: string };
    nationality?: string;
    team?: { id?: number };
    career?: { team?: { id?: number; name?: string }; start?: string | null; end?: string | null }[];
  }>('coachs', { team: teamId }, 86400, signal)
  const matchesCoach = (row: (typeof rows)[number]) => !!coach &&
    (!coach.dateOfBirth || !row.birth?.date || coach.dateOfBirth === row.birth.date) &&
    [row.name, [row.firstname, row.lastname].filter(Boolean).join(' ')].some((label) =>
      label && apiFootballPlayerNameMatches(label, coach.name))

  const today = new Date().toISOString().slice(0, 10)
  const current = rows.flatMap((row) => {
    if (row.team?.id != null && row.team.id !== teamId) return []
    const start = row.career?.filter((role) =>
      role.team?.id === teamId && role.end === null && role.start && /^\d{4}-\d{2}-\d{2}$/.test(role.start) && role.start <= today,
    ).map((role) => role.start as string).sort().at(-1)
    return row.id && start ? [{ row, start }] : []
  }).sort((a, b) => b.start.localeCompare(a.start))
  const latest = current.length && current[0].start !== current[1]?.start ? current[0] : undefined
  const candidates = rows.filter(matchesCoach)
  const matched = latest?.row ?? (candidates.length === 1 ? candidates[0] : undefined)
  if (!matched?.id || !Number.isSafeInteger(matched.id) || matched.id <= 0) return null
  const name = candidates.length === 1 && matched === candidates[0] && coach
    ? coach.name : [matched.firstname, matched.lastname].filter(Boolean).join(' ') || matched.name
  if (!name) return null
  const expectedPhoto = `https://media.api-sports.io/football/coachs/${matched.id}.png`
  return {
    id: `api-football-${matched.id}`, name, dateOfBirth: matched.birth?.date,
    nationality: matched.nationality, currentSince: latest?.start,
    photo: matched.photo === expectedPhoto ? matched.photo : undefined,
    career: matched.career?.flatMap(({ team, start, end }) => team?.name ? [{
      name: team.name, from: start ?? undefined, to: end ?? undefined,
    }] : []),
  }
}

export async function getApiFootballTeamSquad(
  teamName: string,
  signal?: AbortSignal,
  leagueId = env.API_FOOTBALL_LEAGUE_ID,
): Promise<ApiFootballSquadPlayer[] | null> {
  const result = await getApiFootballTeamAndSquad(teamName, signal, leagueId)
  return result?.players ?? null
}

function toSeasonMetrics(
  stats: ApiFootballPlayerSeason,
  season: number,
): PlayerSeasonMetrics {
  const minutesPlayed = numericValue(stats.games?.minutes)
  const per90 = (value: number | string | null | undefined) => {
    const total = numericValue(value)
    if (total === null || !minutesPlayed) return null
    return Number(((total / minutesPlayed) * 90).toFixed(2))
  }
  const dribbleAttempts = numericValue(stats.dribbles?.attempts)
  const dribbleSuccesses = numericValue(stats.dribbles?.success)
  const saves = numericValue(stats.goals?.saves)
  const goalsConceded = numericValue(stats.goals?.conceded)
  const shotsFaced = saves !== null && goalsConceded !== null
    ? saves + goalsConceded
    : null

  return {
    matchesPlayed: numericValue(stats.games?.appearences ?? stats.games?.appearances),
    minutesPlayed,
    goals: numericValue(stats.goals?.total),
    assists: numericValue(stats.goals?.assists),
    xG: null,
    xA: null,
    shotsPer90: per90(stats.shots?.total),
    shotsTotal: numericValue(stats.shots?.total),
    passCompletion: numericValue(stats.passes?.accuracy),
    progressivePasses: null,
    tacklesPer90: per90(stats.tackles?.total),
    tacklesTotal: numericValue(stats.tackles?.total),
    interceptionsTotal: numericValue(stats.tackles?.interceptions),
    interceptions: per90(stats.tackles?.interceptions),
    dribblesSuccess:
      dribbleAttempts && dribbleSuccesses !== null
        ? Number(((dribbleSuccesses / dribbleAttempts) * 100).toFixed(2))
        : null,
    savesPer90: per90(stats.goals?.saves),
    saves,
    goalsConceded,
    goalsConcededPer90: per90(goalsConceded),
    passesPer90: per90(stats.passes?.total),
    passesTotal: numericValue(stats.passes?.total),
    averageRating: numericValue(stats.games?.rating),
    savePercentage:
      shotsFaced !== null && shotsFaced > 0 && saves !== null
        ? Number(((saves / shotsFaced) * 100).toFixed(2))
        : null,
    season,
    competition: stats.league?.name ?? 'Unknown competition',
  }
}

export async function getPlayerSeasonMetricsForTeam(
  playerName: string,
  teamName: string,
  season: number,
  leagueId = getApiFootballLeagueId('PL'),
): Promise<PlayerSeasonMetrics | null> {
  if (!isApiFootballConfigured()) return null
  const apiTeamId = (await getApiFootballLeagueTeam(teamName, season, undefined, leagueId))?.team?.id
  if (!apiTeamId) return null

  const currentSquads = await request<{
    team?: { id?: number }
    players?: { id?: number; name?: string }[]
  }>('players/squads', { team: apiTeamId }, 86400)
  const squad = currentSquads.find((entry) => entry.team?.id === apiTeamId)
  const squadMatches = (squad?.players ?? []).filter((player) =>
    player.id && player.name && apiFootballPlayerNameMatches(player.name, playerName),
  )
  let apiPlayerId = squadMatches.length === 1 ? squadMatches[0].id : null

  if (!apiPlayerId) {
    const seasonPlayers = await request<ApiFootballPlayerRecord>('players', {
      team: apiTeamId,
      season,
      league: leagueId,
    }, 86400)
    const matches = seasonPlayers.filter((player) =>
      player.player?.id &&
      player.player.name &&
      apiFootballPlayerNameMatches(player.player.name, playerName),
    )
    if (matches.length === 1) apiPlayerId = matches[0].player?.id ?? null
  }
  if (!apiPlayerId) return null

  const playerRecords = await request<ApiFootballPlayerRecord>('players', {
    id: apiPlayerId,
    season,
  }, 86400)
  const record = playerRecords.find((entry) => entry.player?.id === apiPlayerId)
  const selectedStats = record?.statistics?.find((entry) =>
    entry.team?.id === apiTeamId && entry.league?.id === leagueId,
  )

  return selectedStats ? toSeasonMetrics(selectedStats, season) : null
}

export async function getPlayerSeasonMetrics(
  localPlayerId: number,
  playerName: string,
): Promise<PlayerSeasonMetrics | null> {
  if (!isApiFootballConfigured()) return null
  const apiPlayerId = await resolveApiFootballPlayerId(localPlayerId, playerName)
  if (!apiPlayerId) return null

  const season = apiFootballSeasonYear()
  const playerRecords = await request<ApiFootballPlayerRecord>('players', {
    id: apiPlayerId,
    season,
    league: env.API_FOOTBALL_LEAGUE_ID,
  }, 86400)
  const record = playerRecords.find((entry) => entry.player?.id === apiPlayerId)
  const stats = record?.statistics?.find((entry) =>
    env.API_FOOTBALL_LEAGUE_ID === undefined ||
    entry.league?.id === env.API_FOOTBALL_LEAGUE_ID,
  )
  if (!stats) return null
  return toSeasonMetrics(stats, season)
}

export function apiFootballSeasonYear(now = new Date()): number {
  return env.API_FOOTBALL_SEASON ?? (now.getUTCFullYear() - (now.getUTCMonth() < 6 ? 1 : 0))
}

export async function getPlayerCareerTeams(playerId: number) {
  const clubs = await request<{ team?: { id?: number; name?: string }; seasons?: number[] }>(
    'players/teams', { player: playerId }, 86400,
  )
  return clubs.flatMap(({ team, seasons }) =>
    team?.id && team.name ? [{
      team: { id: team.id, name: team.name },
      seasons: [...new Set(seasons?.filter(Number.isInteger))].sort((a, b) => b - a),
    }] : [],
  ).sort((a, b) => (b.seasons[0] ?? 0) - (a.seasons[0] ?? 0))
}

export function getApiFootballPlayerId(localPlayerId: number): number | null {
  return parseMap(env.API_FOOTBALL_PLAYER_MAP)[String(localPlayerId)] ?? null
}

export async function findVerifiedApiFootballPlayerId(name: string, birthDate: string) {
  const normalized = normalizePlayerSearchName(name)
  const surname = name.trim().split(/\s+/).at(-1) ?? ''
  if (!normalized || surname.length < 4 || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null
  const profiles = await request<{ player?: {
    id: number; name?: string; firstname?: string; lastname?: string; birth?: { date?: string }
  } }>('players/profiles', { search: surname }, 86400)
  const matches = new Set(profiles.flatMap(({ player }) => {
    if (!player || !Number.isSafeInteger(player.id) || player.id <= 0 || player.birth?.date !== birthDate) return []
    const names = [player.name ?? '', `${player.firstname ?? ''} ${player.lastname ?? ''}`]
    const sameName = names.some((candidate) => normalizePlayerSearchName(candidate) === normalized) ||
      apiFootballPlayerNameMatches(player.name ?? '', name)
    return sameName ? [player.id] : []
  }))
  return matches.size === 1 ? [...matches][0] : null
}

export async function resolveApiFootballPlayerId(localPlayerId: number, playerName: string, apiFootballId?: number | null): Promise<number | null> {
  const mapped = apiFootballId ?? getApiFootballPlayerId(localPlayerId)
  if (mapped || !isApiFootballConfigured()) return mapped
  const players = await request<{ player?: { id?: number; name?: string } }>('players', {
    search: playerName,
    season: apiFootballSeasonYear(),
    league: env.API_FOOTBALL_LEAGUE_ID,
  }, 86400)
  const normalizedName = normalizePlayerName(playerName).join('')
  const ids = [...new Set(players.flatMap(({ player }) =>
    player?.id && normalizePlayerName(player.name ?? '').join('') === normalizedName ? [player.id] : [],
  ))]
  return ids.length === 1 ? ids[0] : null
}
