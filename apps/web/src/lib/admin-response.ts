import 'server-only'
import { NextResponse } from 'next/server'
import { getCurrentSession } from '@/lib/auth'
import { logServerError } from '@/lib/server-logger'
import { hasAdminMfa } from '@/lib/admin-mfa'

export const adminHeaders = { 'Cache-Control': 'private, no-store' }

export function adminJson(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: adminHeaders })
}

export async function adminResponse(operation: (session: NonNullable<Awaited<ReturnType<typeof getCurrentSession>>>) => Promise<Response>) {
  try {
    const session = await getCurrentSession()
    if (session?.user.role !== 'ADMIN') return adminJson({ error: 'Not found' }, 404)
    if (!await hasAdminMfa(session.sessionId, session.user.id)) return adminJson({ error: 'Authenticator verification required' }, 403)
    return await operation(session)
  } catch (error) {
    logServerError('admin_request_failed', { reason: error instanceof Error ? error.name : 'UnknownError' })
    return adminJson({ error: 'Service unavailable' }, 503)
  }
}
