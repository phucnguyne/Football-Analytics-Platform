import { NextResponse } from 'next/server'
import { Prisma } from '@app/database'
import prisma from '@app/database/src/client'
import { getUserId } from '@/lib/auth'
import { competitions, defaultCompetition } from '@/lib/competition-seasons'
import { isEntityId, upcomingStatuses } from '@/lib/dashboard'
import { toAccountProfile } from '@/lib/account/profile'

const domesticLeagueIds = competitions
  .filter(({ code }) => code !== 'CL' && code !== 'WC')
  .map(({ id }) => id)

const matchSelect = {
  id: true,
  utcDate: true,
  homeTeam: { select: { name: true } },
  awayTeam: { select: { name: true } },
} as const
const fixturePageSize = 12
const clubPageSize = 4

function readCursor(cursor: string) {
  const [date, key, extra] = cursor.split('/')
  const id = Number(key)
  const utcDate = new Date(date)
  if (extra !== undefined || !isEntityId(id) || !Number.isFinite(utcDate.getTime()) || utcDate.toISOString() !== date) return null
  return { id, utcDate }
}

function fixturePage<T extends { id: number; utcDate: Date }>(rows: T[], size: number) {
  const last = rows[size - 1]
  return {
    fixtures: rows.slice(0, size),
    nextFixtureCursor: rows.length > size ? `${last.utcDate.toISOString()}/${last.id}` : null,
  }
}

async function teamFixturePages(ids: number[], now: Date) {
  if (!ids.length) return {}
  const statuses = Prisma.join(upcomingStatuses.map((status) => Prisma.sql`${status}::"MatchStatus"`))
  const rows = await prisma.$queryRaw<{
    teamId: number; fixtureCount: number; id: number; utcDate: Date; home: string; away: string
  }[]>`
    SELECT club.id AS "teamId", f.id, f."utcDate", f."fixtureCount", h.name AS home, a.name AS away
    FROM unnest(ARRAY[${Prisma.join(ids)}]::integer[]) AS club(id)
    CROSS JOIN LATERAL (
      SELECT id, "utcDate", "homeTeamId", "awayTeamId", (count(*) OVER ())::integer AS "fixtureCount"
      FROM matches
      WHERE "utcDate" > ${now} AND status IN (${statuses})
        AND ("homeTeamId" = club.id OR "awayTeamId" = club.id)
      ORDER BY "utcDate", id
      LIMIT ${clubPageSize + 1}
    ) AS f
    JOIN teams h ON h.id = f."homeTeamId"
    JOIN teams a ON a.id = f."awayTeamId"
    ORDER BY club.id, f."utcDate", f.id
  `
  const byTeam = new Map<number, typeof rows>()
  for (const row of rows) {
    const group = byTeam.get(row.teamId)
    if (group) group.push(row)
    else byTeam.set(row.teamId, [row])
  }
  return Object.fromEntries(ids.map((id) => {
    const group = byTeam.get(id) ?? []
    const fixtures = group.map(({ id, utcDate, home, away }) => ({ id, utcDate, homeTeam: { name: home }, awayTeam: { name: away } }))
    return [id, { ...fixturePage(fixtures, clubPageSize), fixtureCount: group[0]?.fixtureCount ?? 0 }]
  }))
}

const privateHeaders = { 'Cache-Control': 'private, no-store' }

export async function GET(request?: Request) {
  const userId = await getUserId()
  if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const after = request ? new URL(request.url).searchParams.get('after') : null
  const team = request ? new URL(request.url).searchParams.get('team') : null
  const teamId = team === null ? null : Number(team)
  const cursor = after === null ? null : readCursor(after)
  if (after !== null && !cursor) return NextResponse.json({ error: 'invalid cursor' }, { status: 400 })

  const favorites = await prisma.favorite.findMany({
    where: { userId, entityType: 'TEAM' },
    select: { entityId: true },
  })
  const ids = favorites.map(({ entityId }) => Number(entityId)).filter(isEntityId)
  if (teamId !== null && !ids.includes(teamId)) return NextResponse.json({ error: 'team not followed' }, { status: 404 })
  const scope = teamId === null ? ids : [teamId]
  const now = new Date()
  const scheduled: Prisma.MatchWhereInput = { utcDate: { gt: now }, status: { in: [...upcomingStatuses] } }
  const upcoming: Prisma.MatchWhereInput = {
    ...scheduled, OR: [{ homeTeamId: { in: scope } }, { awayTeamId: { in: scope } }],
  }
  const pageSize = teamId === null ? fixturePageSize : clubPageSize
  const fixturesQuery = prisma.match.findMany({
    where: cursor ? {
      AND: [upcoming, { OR: [
        { utcDate: { gt: cursor.utcDate } },
        { utcDate: cursor.utcDate, id: { gt: cursor.id } },
      ] }],
    } : upcoming,
    select: matchSelect,
    orderBy: [{ utcDate: 'asc' }, { id: 'asc' }],
    take: pageSize + 1,
  })
  if (cursor || teamId !== null) return NextResponse.json(fixturePage(await fixturesQuery, pageSize), { headers: privateHeaders })

  const [favoriteTeams, fixtures, recent, fixtureCount, user, fixturesByTeam] = await Promise.all([
    prisma.team.findMany({
      where: { id: { in: ids } },
      select: {
        id: true, name: true, shortName: true, crest: true,
        standings: {
          where: {
            type: 'TOTAL',
            position: { gt: 0 },
            season: {
              isCurrent: true,
              league: { OR: [{ id: { in: domesticLeagueIds } }, { name: defaultCompetition.name }] },
            },
          },
          orderBy: [{ season: { startDate: 'desc' } }, { updatedAt: 'desc' }, { id: 'asc' }],
          take: 1,
          select: { position: true, season: { select: { league: { select: { name: true } } } } },
        },
      },
      orderBy: { name: 'asc' },
    }),
    fixturesQuery,
    prisma.prediction.findMany({
      where: { userId },
      select: {
        id: true,
        mode: true,
        prediction: true,
        homeGoals: true, awayGoals: true, stake: true, payout: true,
        correct: true,
        match: {
          select: { ...matchSelect, status: true, score: { select: { winner: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
    prisma.match.count({ where: upcoming }),
    prisma.user.findUnique({ where: { id: userId }, select: { displayName: true, username: true, profileUpdatedAt: true, stars: true } }),
    teamFixturePages(ids, now),
  ])
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const teams = favoriteTeams.map(({ standings: [row], ...team }) => ({
    ...team,
    standing: row ? { position: row.position, league: row.season.league.name } : null,
  }))
  const predictions = recent.map(({ match, correct, ...entry }) => {
    const { status, score, ...fixture } = match
    const result = score?.winner === 'HOME' ? 'HOME_WIN'
      : score?.winner === 'AWAY' ? 'AWAY_WIN' : score?.winner
    return {
      ...entry,
      match: fixture,
      correct: entry.stake ? correct : correct ?? (status === 'FINISHED' && result ? entry.prediction === result : null),
    }
  })
  const pushPublicKey = process.env.VAPID_PUBLIC_KEY || null
  return NextResponse.json({
    teams, ...fixturePage(fixtures, fixturePageSize), fixtureCount, fixturesByTeam, predictions, pushPublicKey,
    profile: toAccountProfile(user), stars: user.stars,
  }, {
    headers: privateHeaders,
  })
}
