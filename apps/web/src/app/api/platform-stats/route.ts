import { NextResponse } from 'next/server'
import { getCurrentSession } from '@/lib/auth'
import { hasAdminMfa } from '@/lib/admin-mfa'
import prisma from '@app/database/src/client'

const privateHeaders = { 'Cache-Control': 'private, no-store' }

export async function GET() {
  try {
    const session = await getCurrentSession()
    const user = session?.user
    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json({ error: user ? 'Forbidden' : 'Unauthorized' }, {
        status: user ? 403 : 401,
        headers: privateHeaders,
      })
    }
    if (!await hasAdminMfa(session.sessionId, user.id)) {
      return NextResponse.json({ error: 'Authenticator verification required' }, { status: 403, headers: privateHeaders })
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

