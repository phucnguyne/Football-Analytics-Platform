import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'

const safeMethods = new Set(['GET', 'HEAD'])
const adminPage = /^\/admin(?:\/|$)/
const privatePage = /^\/(?:admin|dashboard|login|register|forgot-password|verify-email|reset-password|account)(?:\/|$)/
const tokenPage = /^\/(?:verify-email|reset-password)(?:\/|$)/
const privateMatchApi = /^\/api\/matches\/[^/]+\/(?:comments|insights)(?:\/|$)/
const privateApi = /^\/api\/(?:admin|auth|dashboard|favorites|push|internal|platform-stats|predictions)(?:\/|$)/
const costlyPublicRead = /^\/api\/(?:search|teams|persons|competitions)(?:\/|$)/
const costlyMatchRead = /^\/api\/matches\/[^/]+(?:\/(?:shots|tactics))?\/?$/

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname
  const hasToken = [...request.nextUrl.searchParams.keys()].some((key) => key.toLowerCase() === 'token')
  if (path === '/api' || path.startsWith('/api/')) {
    const origin = request.headers.get('origin')
    const canonical = new URL(process.env.NEXTAUTH_URL ?? 'http://localhost:3000').origin
    const foreign = origin !== null && origin !== canonical
    const browserWrite = !safeMethods.has(request.method) && !path.startsWith('/api/internal/')
    if (foreign || (browserWrite && (origin === null || request.headers.get('sec-fetch-site') === 'cross-site'))) {
      return NextResponse.json({ error: 'Forbidden origin' }, {
        status: 403,
        headers: { 'Cache-Control': 'no-store', Vary: 'Origin' },
      })
    }

    if (safeMethods.has(request.method) && (costlyPublicRead.test(path) || costlyMatchRead.test(path))) {
      const allowed = await import('@/lib/request-budget').then(({ reservePublicRead }) => reservePublicRead(request.headers)).catch(() => null)
      if (!allowed) return NextResponse.json({ error: allowed === null ? 'Service unavailable' : 'Too many requests' }, {
        status: allowed === null ? 503 : 429,
        headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' },
      })
    }

    const response = NextResponse.next()
    if (privateApi.test(path) || privateMatchApi.test(path) || hasToken) response.headers.set('Cache-Control', 'private, no-store')
    return response
  }

  const nonce = randomBytes(18).toString('base64')
  const dev = process.env.NODE_ENV === 'development'
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL
  const connections = supabase
    ? [new URL(supabase).origin, new URL(supabase).origin.replace(/^http/, 'ws')].join(' ')
    : ''
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ${connections}${dev ? ' ws: wss:' : ''}`.trim(),
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')

  const headers = new Headers(request.headers)
  headers.set('Content-Security-Policy', csp)
  // Resolve access before the root loading boundary can commit a streamed 200.
  const denyAdmin = adminPage.test(path) &&
    !await import('@/lib/auth-session').then(({ canOpenAdmin }) => canOpenAdmin(request))
  const response = denyAdmin
    ? NextResponse.rewrite(new URL('/404', request.url), { status: 404, request: { headers } })
    : NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', csp)
  if (privatePage.test(path) || hasToken) {
    response.headers.set('Cache-Control', 'private, no-store')
  }
  if (tokenPage.test(path) || hasToken) {
    response.headers.set('Referrer-Policy', 'no-referrer')
  }
  return response
}

export const config = {
  matcher: ['/api/:path*', '/((?!_next/|\\.well-known/|.*\\.[^/]+$).*)'],
}
