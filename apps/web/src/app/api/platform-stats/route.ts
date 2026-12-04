import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth'
import prisma from '@app/database/src/client'

const privateHeaders = { 'Cache-Control': 'private, no-store' }

export async function GET() {
  try {
    const user = await getCurrentUser()
    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json({ error: user ? 'Forbidden' : 'Unauthorized' }, {
        status: user ? 403 : 401,
        headers: privateHeaders,
      })
    }

    const [matchCount, playerCount, finishedCount, leagueCount] = await Promise.all([
      prisma.match.count(),
      prisma.player.count(),
      prisma.match.count({ where: { status: 'FINISHED' } }),
      prisma.league.count(),
    ])

    return NextResponse.json(
      { matchCount, playerCount, finishedCount, leagueCount },
      { headers: privateHeaders }
    )
  } catch {
    return NextResponse.json(
      { error: 'Platform totals are unavailable' },
      { status: 503, headers: privateHeaders },
    )
  }
}

