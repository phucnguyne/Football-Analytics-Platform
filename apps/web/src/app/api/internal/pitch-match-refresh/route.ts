import { timingSafeEqual } from 'node:crypto'
import { refreshPitchMatches } from '@/services/pitch-match-refresh.service'
import { logServerError } from '@/lib/server-logger'

export const runtime = 'nodejs'
export const maxDuration = 45

const headers = { 'Cache-Control': 'private, no-store' }

export async function POST(request: Request) {
  const expected = Buffer.from(process.env.PITCH_MATCH_SYNC_SECRET ?? '')
  const supplied = Buffer.from(request.headers.get('x-pitch-sync-secret') ?? '')
  if (expected.length < 32 || expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return Response.json({ error: 'unauthorized' }, { status: 401, headers })
  }
  const key = process.env.PITCH_API_KEY?.trim()
  if (!key) return Response.json({ error: 'unavailable' }, { status: 503, headers })
  try {
    return Response.json(await refreshPitchMatches(key), { headers })
  } catch {
    logServerError('pitch_match_worker_failed', { status: 503 })
    return Response.json({ error: 'unavailable' }, { status: 503, headers })
  }
}
