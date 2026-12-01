import { setTimeout as delay } from 'node:timers/promises'

async function main() {
  const app = new URL(process.argv[2])
  const sha = process.env.RELEASE_SHA
  if (app.protocol !== 'https:' || app.href !== app.origin + '/' || !/^[a-f0-9]{40}$/.test(sha ?? '')) {
    throw new Error('Supply an HTTPS deployment origin and its commit in RELEASE_SHA')
  }
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS
  const headers = bypass ? { 'x-vercel-protection-bypass': bypass } : {}
  const get = (route) => fetch(new URL(route, app), {
    headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000),
  })

  let problem = ''
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const response = await get('/api/health/ready')
      const deployed = response.headers.get('x-release-sha')
      problem = response.status !== 200 ? `Readiness returned HTTP ${response.status}`
        : deployed !== sha ? 'The domain has not picked up the release commit' : ''
    } catch {
      problem = 'Could not reach readiness on the deployment'
    }
    if (!problem) break
    if (attempt < 5) await delay(5000)
  }
  if (problem) throw new Error(problem)

  const providers = await get('/api/auth/providers')
  if (!providers.ok || (await providers.json()).credentials?.type !== 'credentials') {
    throw new Error('NextAuth Credentials provider is unavailable')
  }
  for (const route of ['/login', '/register', '/forgot-password', '/verify-email', '/reset-password']) {
    const response = await get(route)
    await response.body?.cancel()
    if (!response.ok) throw new Error(`${route} returned HTTP ${response.status}`)
    if (!response.headers.get('cache-control')?.includes('no-store')) {
      throw new Error(`${route} must send Cache-Control: no-store`)
    }
    if (['/verify-email', '/reset-password'].includes(route) &&
        response.headers.get('referrer-policy') !== 'no-referrer') {
      throw new Error(`${route} must send Referrer-Policy: no-referrer`)
    }
  }
  console.log(`Auth deployment ${sha} passed readiness and route checks at ${app.origin}`)
}

main().catch((error) => {
  console.error(error instanceof TypeError ? 'Could not reach the configured deployment or read its response' : error.message)
  process.exitCode = 1
})
