import { randomBytes, randomUUID } from 'node:crypto'
import { setTimeout } from 'node:timers/promises'

const { APP_ORIGIN, STAGING_TEAM_ID, STAGING_MATCH_ID, MAILOSAUR_SERVER_ID, MAILOSAUR_API_KEY,
  VERCEL_AUTOMATION_BYPASS } = process.env

async function main() {
  const app = new URL(APP_ORIGIN)
  check(app.protocol === 'https:' && app.href === app.origin + '/', 'A canonical HTTPS staging URL is required')
  check(/^\d+$/.test(STAGING_TEAM_ID ?? '') && /^\d+$/.test(STAGING_MATCH_ID ?? ''), 'Staging fixture IDs are required')
  check(/^[a-z0-9]+$/i.test(MAILOSAUR_SERVER_ID ?? '') && MAILOSAUR_API_KEY, 'Staging mailbox credentials are required')

  const address = () => `football-smoke-${randomUUID()}@${MAILOSAUR_SERVER_ID}.mailosaur.net`
  const first = address()
  const second = address()
  const password = randomBytes(24).toString('base64url')
  const newPassword = randomBytes(24).toString('base64url')
  const callbackPath = `/matches/${STAGING_MATCH_ID}`
  const favorite = `/api/favorites/${STAGING_TEAM_ID}`
  const auth = (route, body) => request(app, '/api/auth/' + route, { method: 'POST', body })

  check((await request(app, '/api/dashboard')).status === 401, 'Guest dashboard must return 401')
  const registrations = await Promise.all([first.toUpperCase(), first, second].map((email) =>
    auth('register', { email, callbackUrl: email === second ? 'https://outside.invalid' : callbackPath })))
  check(registrations.every(({ status }) => status === 202), 'Registration requests must return 202')

  const verification = await Promise.all([first, second].map((email) => readMailLink(app, email, 'Verify your email', '/verify-email')))
  const scanner = await request(app, '/verify-email')
  check(scanner.ok && scanner.headers.get('referrer-policy') === 'no-referrer' &&
    scanner.headers.get('cache-control')?.includes('no-store'), 'Verification GET must protect the form')
  check((await auth('reset-password', { token: verification[0], password })).status === 400, 'Wrong token purpose must fail')
  const redeemed = await Promise.all([0, 0, 1].map((index) => auth('verify-email', { token: verification[index], password })))
  check(redeemed.slice(0, 2).filter(({ ok }) => ok).length === 1, 'A verification link must redeem only once')
  const verified = await redeemed.slice(0, 2).find(({ ok }) => ok).json()
  check(verified.callbackPath === callbackPath, 'Verification must preserve an internal match callback')
  check(redeemed[2].ok && (await redeemed[2].json()).callbackPath === '/', 'External verification callback must be removed')

  const [device1, device2, other] = await Promise.all([
    signIn(app, first, password, callbackPath), signIn(app, first, password), signIn(app, second, password),
  ])
  try {
    check((await request(app, '/api/platform-stats', { cookies: device1 })).status === 403, 'USER must get 403 for ADMIN API')
    check((await request(app, favorite, { method: 'PUT', cookies: device1 })).ok, 'Verified account must be able to follow the staging club')
    const personal = await request(app, '/api/dashboard', { cookies: device1 })
    const another = await request(app, '/api/dashboard', { cookies: other })
    check(personal.headers.get('cache-control')?.includes('no-store'), 'Dashboard must be private')
    check((await personal.json()).teams.some(({ id }) => String(id) === STAGING_TEAM_ID), 'Favorite must appear for its owner')
    check((await another.json()).teams.length === 0, 'Another account must not see the favorite')

    check((await auth('forgot-password', { email: first })).status === 202, 'Recovery request must return 202')
    const token = await readMailLink(app, first, 'Reset your password', '/reset-password')
    check((await auth('reset-password', { token, password: newPassword })).ok, 'Password reset failed')
    const revoked = await Promise.all([device1, device2].map((cookies) => request(app, '/api/dashboard', { cookies })))
    check(revoked.every(({ status }) => status === 401), 'Reset must revoke both existing sessions')
    check((await request(app, '/api/dashboard', { cookies: other })).ok, 'Reset must leave another account signed in')
    const recovered = await signIn(app, first, newPassword)
    await request(app, favorite, { method: 'DELETE', cookies: recovered })
    await signOut(app, recovered)
    console.log('Staging mailbox, registration, permissions, follow, and recovery smoke passed')
  } finally {
    await Promise.allSettled([device1, device2, other].map((cookies) => signOut(app, cookies)))
  }
}

function check(value, message) {
  if (!value) throw new Error(message)
}

async function request(app, path, { method = 'GET', body, cookies } = {}) {
  const headers = new Headers()
  if (VERCEL_AUTOMATION_BYPASS) headers.set('x-vercel-protection-bypass', VERCEL_AUTOMATION_BYPASS)
  if (cookies?.size) headers.set('Cookie', [...cookies.entries()].map(([key, value]) => `${key}=${value}`).join('; '))
  if (method !== 'GET') headers.set('Origin', app.origin)
  if (body && !(body instanceof URLSearchParams)) headers.set('Content-Type', 'application/json')
  const response = await fetch(new URL(path, app), {
    method, headers, redirect: 'manual', signal: AbortSignal.timeout(20_000),
    body: body instanceof URLSearchParams ? body : body && JSON.stringify(body),
  })
  for (const value of response.headers.getSetCookie()) {
    const pair = value.split(';', 1)[0]
    const equals = pair.indexOf('=')
    if (pair.slice(equals + 1)) cookies?.set(pair.slice(0, equals), pair.slice(equals + 1))
    else cookies?.delete(pair.slice(0, equals))
  }
  return response
}

async function signIn(app, email, password, callbackUrl = '/dashboard') {
  const cookies = new Map()
  const csrfResponse = await request(app, '/api/auth/csrf', { cookies })
  check(csrfResponse.ok, 'Could not obtain NextAuth CSRF token')
  const { csrfToken } = await csrfResponse.json()
  const started = performance.now()
  const response = await request(app, '/api/auth/callback/credentials', {
    method: 'POST', cookies, body: new URLSearchParams({ email, password, callbackUrl, csrfToken, json: 'true' }),
  })
  console.log(`Staging Credentials callback latency ${Math.round(performance.now() - started)}ms`)
  check(response.ok && (await response.json()).url === new URL(callbackUrl, app).href, 'Credentials callback failed')
  check((await request(app, '/api/dashboard', { cookies })).ok, 'NextAuth did not issue an active session')
  return cookies
}

async function signOut(app, cookies) {
  const response = await request(app, '/api/auth/csrf', { cookies })
  const { csrfToken } = await response.json()
  await request(app, '/api/auth/signout', {
    method: 'POST', cookies, body: new URLSearchParams({ csrfToken, callbackUrl: '/', json: 'true' }),
  })
}

async function readMailLink(app, recipient, subject, path) {
  const headers = {
    authorization: 'Basic ' + Buffer.from('api:' + MAILOSAUR_API_KEY).toString('base64'),
    'content-type': 'application/json',
  }
  const inbox = new URL('https://mailosaur.com/api/messages/search')
  inbox.searchParams.set('server', MAILOSAUR_SERVER_ID)
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await fetch(inbox, {
      method: 'POST', headers, body: JSON.stringify({ sentTo: recipient, subject }),
      signal: AbortSignal.timeout(8000), redirect: 'error',
    })
    check(response.ok, 'Staging mailbox search failed')
    const message = (await response.json()).items?.[0]
    if (message) {
      const mail = await fetch(`https://mailosaur.com/api/messages/${encodeURIComponent(message.id)}`, {
        headers, signal: AbortSignal.timeout(8000), redirect: 'error',
      })
      check(mail.ok, 'Staging mailbox retrieval failed')
      const text = (await mail.json()).text?.body ?? ''
      const link = new URL(text.match(/https:\/\/\S+/)?.[0] ?? 'https://missing.invalid')
      const token = new URLSearchParams(link.hash.slice(1)).get('token')
      check(link.origin === app.origin && link.pathname === path && !link.search &&
        /^[A-Za-z0-9_-]{43}$/.test(token ?? ''), 'Staging mail link is invalid')
      return token
    }
    await setTimeout(5000)
  }
  throw new Error('Staging mailbox did not receive the expected message in time')
}

main().catch((error) => {
  console.error(error instanceof TypeError ? 'Staging configuration or network failure' : error.message)
  process.exitCode = 1
})
