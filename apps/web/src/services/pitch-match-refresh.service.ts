import 'server-only'
import { randomUUID } from 'node:crypto'
import { Prisma } from '@app/database'
import prisma from '@app/database/src/client'
import { AnalyticsBudgetReached, analyticsRequests } from '@app/database/src/analytics-requests'
import { fixtureFingerprint, readMatchCoverage, selectVerifiedShots } from '@app/database/src/match-coverage'
import { normalizePitchShots, type PitchShots } from '@app/database/src/pitch-api-analytics'
import { matchesPitchKickoff, normalizePitchLive, pitchFixtureKey, pitchRefreshWindowMs, readPitchFinal, type PitchFinalCoverage, type PitchLiveResponse } from '@app/database/src/pitch-api-live'
import { matchesPitchFixture, pitchApiClient, pitchApiEvents, type PitchEvents, type PitchFixture } from '@app/database/src/pitch-api-match-details'
import { premierLeagueMatchWhere } from '@/lib/competition-seasons'
import { logServerError } from '@/lib/server-logger'

const liveIntervalMs = 30_000
const finalIntervalMs = 90_000
const catalogue = new Map<number, { expiresAt: number; matches: Promise<PitchFixture[]> }>()
const clubs = { select: { id: true, name: true, shortName: true } } as const
const json = (value: object) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject

function leagueMatches(client: ReturnType<typeof pitchApiClient>, year: number) {
  const cached = catalogue.get(year)
  if (cached && cached.expiresAt > Date.now()) return cached.matches
  const matches = client.premierLeagueFixtures(year, 'all').catch(error => {
    if (catalogue.get(year)?.matches === matches) catalogue.delete(year)
    throw error
  })
  catalogue.set(year, { matches, expiresAt: Date.now() + 5 * 60_000 })
  return matches
}

export async function refreshPitchMatches(key: string, now = new Date()) {
  const matches = await prisma.match.findMany({
    where: { ...premierLeagueMatchWhere, season: { isCurrent: true },
      utcDate: { gte: new Date(+now - pitchRefreshWindowMs), lte: now }, status: { in: ['IN_PLAY', 'PAUSED', 'FINISHED'] } },
    select: { id: true, utcDate: true, status: true, rawData: true, homeTeam: clubs, awayTeam: clubs,
      season: { select: { year: true } }, score: { select: { homeTeamGoals: true, awayTeamGoals: true } }, pitchRefresh: true },
    orderBy: { utcDate: 'desc' },
  })
  const eligible = matches.flatMap(match => {
    const finished = match.status === 'FINISHED'
    if ((finished && !match.score) || !match.season) return []
    const fixtureKey = pitchFixtureKey(match)
    const phaseKey = finished ? fixtureFingerprint(match) : fixtureKey
    const previous = match.pitchRefresh?.fixtureKey === fixtureKey ? match.pitchRefresh : null
    if (previous?.phaseKey === phaseKey && +previous.nextPollAt > +now) return []
    const final = readPitchFinal(match, previous)
    const savedEvents = readMatchCoverage(match.rawData).events?.values
    const needsEvents = finished && !savedEvents?.length && !final?.events?.length
    const needsShots = finished && !selectVerifiedShots(match) && !final?.shots
    if (finished && !needsEvents && !needsShots) return []
    return [{ match, finished, fixtureKey, phaseKey, final, needsEvents, needsShots, savedEvents }]
  }).sort((a, b) => Number(a.finished) - Number(b.finished)).slice(0, 12)

  const requests = analyticsRequests(30)
  const client = pitchApiClient(key, requests.request)
  let stored = 0
  const outcomes = await Promise.allSettled(eligible.map(async item => {
    const { match, finished, fixtureKey, phaseKey, final, savedEvents } = item
    const token = randomUUID()
    const [claimed] = await prisma.$queryRaw<{ provider: Prisma.JsonValue; live: Prisma.JsonValue }[]>`
      INSERT INTO public.pitch_match_refreshes AS sync ("matchId", "fixtureKey", "phaseKey", "claimToken", "nextPollAt")
      SELECT m.id, ${fixtureKey}, ${phaseKey}, ${token}, ${new Date(+now + 60_000)}
      FROM public.matches m
      LEFT JOIN public.match_scores s ON s."matchId" = m.id
      WHERE m.id = ${match.id} AND m."utcDate" = ${match.utcDate}
        AND m."homeTeamId" = ${match.homeTeam.id} AND m."awayTeamId" = ${match.awayTeam.id}
        AND ((${finished} AND m.status = 'FINISHED'
              AND s."homeTeamGoals" = ${match.score?.homeTeamGoals ?? null} AND s."awayTeamGoals" = ${match.score?.awayTeamGoals ?? null})
          OR (NOT ${finished} AND m.status IN ('IN_PLAY', 'PAUSED')))
      ON CONFLICT ("matchId") DO UPDATE SET
        provider = CASE WHEN sync."fixtureKey" = EXCLUDED."fixtureKey" THEN sync.provider END,
        live = CASE WHEN sync."fixtureKey" = EXCLUDED."fixtureKey" THEN sync.live END,
        final = CASE WHEN sync."phaseKey" = EXCLUDED."phaseKey" THEN sync.final END,
        "fixtureKey" = EXCLUDED."fixtureKey", "phaseKey" = EXCLUDED."phaseKey",
        "claimToken" = EXCLUDED."claimToken", "nextPollAt" = EXCLUDED."nextPollAt"
      WHERE sync."phaseKey" <> EXCLUDED."phaseKey" OR sync."nextPollAt" <= ${now}
      RETURNING provider, live
    `
    if (!claimed) return

    const interval = finished ? finalIntervalMs : liveIntervalMs
    const data: Prisma.PitchMatchRefreshUpdateManyMutationInput = {
      nextPollAt: new Date(Math.floor(+now / liveIntervalMs) * liveIntervalMs + interval),
    }
    let failure: unknown
    try {
      let provider = claimed.provider as PitchFixture | null
      if (!provider || !matchesPitchKickoff(match, provider) || (finished && !matchesPitchFixture(match, provider))) {
        const candidates = (await leagueMatches(client, match.season!.year)).filter(row =>
          matchesPitchKickoff(match, row) && (!finished || matchesPitchFixture(match, row)))
        provider = candidates.length === 1 ? candidates[0] : null
      }
      if (provider) {
        data.provider = json(provider)
        const path = `/matches/${encodeURIComponent(provider.id)}`
        if (finished) {
          const coverage: PitchFinalCoverage = { ...final, fingerprint: phaseKey }
          const [events, shots] = await Promise.allSettled([
            item.needsEvents ? client.get<PitchEvents>(`${path}/events`) : null,
            item.needsShots ? client.get<PitchShots>(`${path}/shots`) : null,
          ])
          if (events.status === 'fulfilled' && events.value) {
            coverage.events = pitchApiEvents(match, provider, events.value).events?.values ?? coverage.events
          }
          if (shots.status === 'fulfilled' && shots.value) {
            const ids = [...new Set(shots.value.periods?.flatMap(period => period.shots?.map(shot => shot.player?.id).filter(Boolean) ?? []))]
            const players = ids.length ? await prisma.player.findMany({ where: { OR: [{ pitchApiId: { in: ids } }, { pitchApiAliases: { some: { sourceId: { in: ids } } } }] },
              select: { id: true, pitchApiId: true, pitchApiAliases: { where: { sourceId: { in: ids } }, select: { sourceId: true } } } }) : []
            const links = new Map<string, Set<number>>()
            for (const player of players) {
              for (const id of [player.pitchApiId, ...player.pitchApiAliases.map(alias => alias.sourceId)]) {
                if (id) links.set(id, (links.get(id) ?? new Set()).add(player.id))
              }
            }
            coverage.shots = normalizePitchShots(match, provider, shots.value,
              ({ id }) => links.get(id)?.size === 1 ? links.get(id)?.values().next().value : undefined,
              coverage.events ?? savedEvents) ?? coverage.shots
          }
          if (coverage.events || coverage.shots) data.final = json(coverage)
          if (events.status === 'rejected') failure = events.reason
          if (shots.status === 'rejected' && !(failure instanceof AnalyticsBudgetReached)) failure = shots.reason
        } else {
          const snapshot = normalizePitchLive(match, provider, await client.get<PitchLiveResponse>(`${path}/live`), +now)
          const before = claimed.live as { fetchedAt?: string } | null
          if (snapshot && (!before?.fetchedAt || Date.parse(snapshot.fetchedAt) > Date.parse(before.fetchedAt))) data.live = json(snapshot)
        }
      }
    } catch (error) { failure = error }
    if (failure instanceof AnalyticsBudgetReached) data.nextPollAt = new Date(+now + Math.max(interval, failure.retryMs))
    const updated = await prisma.pitchMatchRefresh.updateMany({ where: { matchId: match.id, claimToken: token }, data })
    if (updated.count && (data.live || data.final)) stored++
    if (failure && !(failure instanceof AnalyticsBudgetReached)) throw failure
  }))
  const failed = outcomes.filter(result => result.status === 'rejected').length
  if (failed) logServerError('pitch_match_refresh_failed', { count: failed })
  return { eligible: eligible.length, stored, failed, requests: requests.count }
}
