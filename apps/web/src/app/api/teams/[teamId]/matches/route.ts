import { logServerError } from '@/lib/server-logger'
import { premierLeagueMatchWhere } from '@/lib/competition-seasons'
import { NextRequest, NextResponse } from 'next/server'
import prisma from '@app/database/src/client'
import { MatchStatus, type Prisma } from '@app/database'
import { toMatchResponse } from '@/lib/db-helpers'
import { isEntityId } from '@/lib/dashboard'

const maxPageSize = 100

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ teamId: string }> }
) {
  const { teamId } = await params
  const id = Number(teamId)

  if (!/^[1-9]\d*$/.test(teamId) || !isEntityId(id)) {
    return NextResponse.json({ error: 'invalid team id' }, { status: 400 })
  }

  const statusParam = req.nextUrl.searchParams.get('status')
  const limitParam = req.nextUrl.searchParams.get('limit')
  const offsetParam = req.nextUrl.searchParams.get('offset')
  const limit = limitParam === null ? maxPageSize : Number(limitParam)
  const offset = offsetParam === null ? 0 : Number(offsetParam)
  if ((limitParam !== null && !/^[1-9]\d*$/.test(limitParam)) || !Number.isInteger(limit) || limit > maxPageSize) {
    return NextResponse.json({ error: 'invalid limit (1–100)' }, { status: 400 })
  }
  if ((offsetParam !== null && !/^(0|[1-9]\d*)$/.test(offsetParam)) || !Number.isSafeInteger(offset) || offset > 2_147_483_647 - maxPageSize) {
    return NextResponse.json({ error: 'invalid offset' }, { status: 400 })
  }

  const statuses = statusParam === null ? undefined : statusParam.split(',').map(status => status.trim())
  if (statuses && !statuses.every(status => Object.values(MatchStatus).includes(status as MatchStatus))) {
    return NextResponse.json({ error: 'invalid match status' }, { status: 400 })
  }

  try {
    const where: Prisma.MatchWhereInput = {
      ...premierLeagueMatchWhere,
      OR: [{ homeTeamId: id }, { awayTeamId: id }],
      ...(statuses && { status: { in: statuses as MatchStatus[] } }),
    }

    const matches = await prisma.match.findMany({
      where,
      include: {
        homeTeam: true,
        awayTeam: true,
        score: true,
        league: true,
        season: { select: { year: true, endDate: true, isCurrent: true } },
      },
      orderBy: [{ utcDate: 'desc' }, { id: 'desc' }],
      skip: offset,
      take: limit + 1,
    })

    return NextResponse.json({
      matches: matches.slice(0, limit).map((match) => ({ ...toMatchResponse(match), season: match.season })),
      nextOffset: matches.length > limit ? offset + limit : null,
    })
  } catch {
    logServerError('team_matches_failed', { status: 500 })
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
