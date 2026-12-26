import { logServerError } from '@/lib/server-logger'
import { NextRequest, NextResponse } from 'next/server'
import { getCompetitionStandings } from '@/services/standings.service'

const cacheControl = {
  standard: 'public, s-maxage=300, stale-while-revalidate=600',
  historical: 'public, s-maxage=3600, stale-while-revalidate=86400',
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ competition: string }> }
) {
  const { competition } = await params
  try {
    const result = await getCompetitionStandings(competition, req.nextUrl.searchParams)
    return NextResponse.json(result.data, {
      status: 'status' in result ? result.status : undefined,
      headers: result.cache ? { 'Cache-Control': cacheControl[result.cache] } : undefined,
    })
  } catch {
    logServerError('standings_request_failed', { status: 500 })
    return NextResponse.json({ error: 'internal error' }, { status: 500 })
  }
}
