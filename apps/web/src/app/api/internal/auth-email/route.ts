import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { sendAccountEmails } from '@/lib/account/mail-worker'
import { logServerError } from '@/lib/server-logger'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(request: Request) {
  const expected = Buffer.from(process.env.AUTH_MAIL_WORKER_SECRET ?? '')
  const supplied = Buffer.from(request.headers.get('x-auth-mail-secret') ?? '')
  const headers = { 'Cache-Control': 'private, no-store' }
  if (expected.length < 32 || expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers })
  }
  try {
    return NextResponse.json(await sendAccountEmails(), { headers })
  } catch {
    logServerError('auth_email_worker_failed', { status: 503 })
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers })
  }
}
