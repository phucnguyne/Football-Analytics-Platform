const { generateKeyPairSync, randomUUID } = require('node:crypto')
const { execFile } = require('node:child_process')
const { createServer } = require('node:http')
const { resolve } = require('node:path')
const { promisify } = require('node:util')

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/env', () => ({
  env: {
    NEXTAUTH_URL: 'https://smoke.example',
    NEXTAUTH_SECRET: jest.requireActual('node:crypto').randomBytes(32).toString('hex'),
  },
}))
jest.mock('@/lib/api-football', () => ({
  apiFootballSeasonYear: () => 2026, getApiFootballLeagueId: () => 39, getPlayerSeasonMetricsForTeam: async () => null,
}))

if (process.env.RUN_POSTGRES_SMOKE === '1') runPostgresChecks()
else test.skip('PostgreSQL smoke checks (set RUN_POSTGRES_SMOKE=1)', () => {})

function runPostgresChecks() {
  const app = 'https://smoke.example'
  const password = 'Smoke password with a unique pine umbrella and 37 trucks!'
  const nextPassword = 'Smoke password with 93 frogs and a purple telescope!'
  const origin = { origin: app, 'content-type': 'application/json' }

  describe('PostgreSQL smoke checks', () => {
    const database = new URL(process.env.DATABASE_URL)
    if (!['127.0.0.1', 'localhost'].includes(database.hostname) || !/^\/ci(?:_[a-z]+)?$/.test(database.pathname)) {
      throw new Error('Use the dedicated localhost PostgreSQL database named ci or ci_<suffix>')
    }
    const prisma = require('@app/database/src/client').default
    const nextAuth = require('next-auth')
    const { NextRequest } = require('next/server')
    const { authOptions } = require('@/lib/auth')
    const { sendAccountEmails } = require('@/lib/account/mail-worker')
    const auth = {
      register: require('@/app/api/auth/register/route').POST,
      verify: require('@/app/api/auth/verify-email/route').POST,
      forgot: require('@/app/api/auth/forgot-password/route').POST,
      reset: require('@/app/api/auth/reset-password/route').POST,
    }
    const favorite = require('@/app/api/favorites/[teamId]/route')
    const dashboard = require('@/app/api/dashboard/route')
    const stats = require('@/app/api/platform-stats/route')
    const push = require('@/app/api/push/subscription/route')
    const compare = require('@/app/api/persons/compare/route')
    const matches = require('@/app/api/competitions/[competition]/matches/route')
    const teams = require('@/app/api/competitions/[competition]/teams/route')
    const standings = require('@/app/api/competitions/[competition]/standings/route')
    const storedFetch = global.fetch
    const outbox = []
    const email = (label) => `${label}-${randomUUID()}@example.com`
    const leagueId = 2002
    const home = 1_990_410
    const away = 1_990_411
    const fixtureId = 1_990_412
    const newFixtureId = 1_990_415
    const firstPlayer = 1_990_413
    const secondPlayer = 1_990_414
    const pushEndpoint = 'https://fcm.googleapis.com/fcm/send/test-smoke'
    const teamContext = { params: Promise.resolve({ teamId: String(home) }) }
    let season
    let legacyId
    let legacyEmail

    const send = (handler, body, headers = origin) => handler(new Request(app, {
      method: 'POST', headers, body: JSON.stringify(body),
    }))
    const credentials = (address, secret = password) =>
      authOptions.providers[0].options.authorize({ email: address, password: secret }, { headers: {} })
    const issue = async (user) => authOptions.callbacks.jwt({ token: {}, user })
    async function viewer(jwt) {
      if (!jwt) {
        nextAuth.getServerSession.mockResolvedValue(null)
        return null
      }
      const token = await authOptions.callbacks.jwt({ token: jwt })
      const session = await authOptions.callbacks.session({ session: { expires: new Date(Date.now() + 60_000).toISOString() }, token })
      nextAuth.getServerSession.mockResolvedValue(session)
      return session
    }
    function readLink(address, subject) {
      const message = outbox.findLast((item) => item.to[0] === address && item.subject === subject)
      expect(message).toBeDefined()
      const link = new URL(message.text.match(/https:\/\/\S+/)[0])
      expect(link.origin).toBe(app)
      expect(link.search).toBe('')
      return new URLSearchParams(link.hash.slice(1)).get('token')
    }
    function readCode(address, subject) {
      const message = outbox.findLast((item) => item.to[0] === address && item.subject === subject)
      expect(message?.text).toMatch(/^Verification code: [0-9]{6}$/m)
      return message.text.match(/^Verification code: ([0-9]{6})$/m)[1]
    }

    beforeAll(async () => {
      const keys = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      })
      Object.assign(process.env, {
        AUTH_ARGON2_WRITES: 'true', AUTH_PUBLIC_REGISTRATION: 'true', AUTH_REQUIRE_VERIFIED: 'true',
        AUTH_MAIL_PUBLIC_KEY: keys.publicKey, AUTH_MAIL_PRIVATE_KEY: keys.privateKey,
        AUTH_MAIL_GMAIL_USER: '', AUTH_MAIL_GMAIL_APP_PASSWORD: '',
        AUTH_MAIL_FROM: 'test@example.com', RESEND_API_KEY: 'smoke-only',
      })
      global.fetch = jest.fn(async (url, options) => {
        if (String(url).startsWith('https://api.pwnedpasswords.com/range/')) {
          return new Response('0'.repeat(35) + ':0')
        }
        if (url === 'https://api.resend.com/emails') {
          outbox.push(JSON.parse(options.body))
          expect(options.headers['Idempotency-Key']).toMatch(/^football-auth\/[a-f0-9]{64}$/)
          return new Response('{}', { status: 200 })
        }
        throw new Error('Unexpected network request in smoke tests')
      })
      await prisma.league.upsert({
        where: { id: leagueId }, update: {}, create: { id: leagueId, name: 'Bundesliga', country: 'Germany' },
      })
      season = await prisma.season.upsert({
        where: { leagueId_year: { leagueId, year: 2026 } }, update: {},
        create: { leagueId, year: 2026, startDate: new Date('2026-07-01'), endDate: new Date('2027-06-01') },
      })
      await prisma.team.createMany({ data: [
        { id: home, name: 'Smoke Home', shortName: 'H' },
        { id: away, name: 'Smoke Away', shortName: 'A' },
      ] })
      await prisma.match.create({ data: {
        id: fixtureId, utcDate: new Date(Date.now() - 3600_000), status: 'TIMED',
        leagueId, seasonId: season.id, homeTeamId: home, awayTeamId: away,
      } })
      await prisma.player.createMany({ data: [
        { id: firstPlayer, name: 'Smoke Player One', position: 'FORWARD' },
        { id: secondPlayer, name: 'Smoke Player Two', position: 'MIDFIELDER' },
      ] })
      await prisma.playerTeam.createMany({ data: [
        { playerId: firstPlayer, teamId: home }, { playerId: secondPlayer, teamId: away },
      ] })
      const bcrypt = require('bcryptjs')
      legacyEmail = email('legacy')
      const legacy = await prisma.user.create({ data: {
        email: legacyEmail.toUpperCase(), password: await bcrypt.hash(password, 4), role: 'USER',
      } })
      legacyId = legacy.id
      await prisma.favorite.create({ data: { userId: legacyId, entityType: 'TEAM', entityId: String(away) } })
    })

    afterAll(async () => {
      global.fetch = storedFetch
      try {
        await prisma.user.deleteMany({ where: { email: { endsWith: '@example.com', mode: 'insensitive' } } })
        await prisma.authToken.deleteMany({ where: { email: { endsWith: '@example.com' } } })
        await prisma.match.deleteMany({ where: { id: { in: [fixtureId, newFixtureId] } } })
        await prisma.standing.deleteMany({ where: { teamId: { in: [home, away] } } })
        await prisma.teamSeason.deleteMany({ where: { teamId: { in: [home, away] } } })
        await prisma.player.deleteMany({ where: { id: { in: [firstPlayer, secondPlayer] } } })
        await prisma.team.deleteMany({ where: { id: { in: [home, away] } } })
      } finally {
        await prisma.$disconnect()
      }
    })

    test('one-time registration, ownership, Push and two-device recovery', async () => {
      const address = email('new')
      const requests = await Promise.all([
        send(auth.register, { email: address, callbackUrl: `/matches/${fixtureId}` }),
        send(auth.register, { email: address.toUpperCase(), callbackUrl: `/matches/${fixtureId}` }),
      ])
      expect(requests.map((response) => response.status)).toEqual([202, 202])
      expect(await prisma.authToken.count({ where: { email: address } })).toBe(1)
      expect(await prisma.user.count({ where: { normalizedEmail: address } })).toBe(0)
      await sendAccountEmails()
      const code = readCode(address, 'Verify your email')
      const confirmation = { email: address, code, password }
      expect((await send(auth.reset, confirmation)).status).toBe(400)
      expect((await send(auth.verify, { ...confirmation, email: email('other') })).status).toBe(400)
      expect((await send(auth.verify, confirmation, { ...origin, origin: 'https://other.example' })).status).toBe(403)
      const redemptions = await Promise.all([send(auth.verify, confirmation), send(auth.verify, confirmation)])
      expect(redemptions.map((response) => response.status).sort()).toEqual([200, 400])
      const success = redemptions.find((response) => response.ok)
      expect(await success.json()).toEqual({ email: address, callbackPath: `/matches/${fixtureId}` })
      expect(await prisma.user.count({ where: { normalizedEmail: address } })).toBe(1)
      expect((await send(auth.register, { email: address })).status).toBe(202)
      expect(await prisma.authEmailJob.count()).toBe(0)

      const user = await credentials(address.toUpperCase())
      const device1 = await issue(user)
      const device2 = await issue(user)
      await viewer(null)
      expect((await dashboard.GET()).status).toBe(401)
      await viewer(device1)
      expect((await stats.GET()).status).toBe(403)
      expect((await favorite.PUT(new Request(app, { method: 'PUT' }), teamContext)).status).toBe(200)
      expect((await (await dashboard.GET()).json()).teams).toEqual([{ id: home, name: 'Smoke Home' }])
      expect((await push.PUT(new Request(app, {
        method: 'PUT', body: JSON.stringify({ endpoint: pushEndpoint, keys: { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) }, locale: 'en' }),
      }))).status).toBe(200)
      const subscription = await prisma.pushSubscription.findUnique({ where: { endpoint: pushEndpoint } })
      const pushRequest = new Request(app, { headers: { 'x-push-subscription': subscription.id } })
      expect((await push.GET(pushRequest)).status).toBe(204)

      await viewer(device2)
      expect((await push.GET(pushRequest)).status).toBe(403)
      const other = await prisma.user.create({ data: { email: email('other'), emailVerified: new Date() } })
      await viewer(await issue({ ...other, credentialVersion: other.credentialVersion }))
      expect((await (await dashboard.GET()).json()).teams).toEqual([])
      expect((await (await favorite.GET(new Request(app), teamContext)).json()).favorite).toBe(false)
      expect((await push.GET(pushRequest)).status).toBe(403)

      expect((await send(auth.forgot, { email: address })).status).toBe(202)
      expect((await send(auth.forgot, { email: email('unknown') })).status).toBe(202)
      await sendAccountEmails()
      const reset = { email: address, code: readCode(address, 'Reset your password'), password: nextPassword }
      expect((await send(auth.reset, reset)).status).toBe(200)
      expect((await send(auth.reset, reset)).status).toBe(400)
      expect(await prisma.pushSubscription.findUnique({ where: { endpoint: pushEndpoint } })).toBeNull()
      await expect(authOptions.callbacks.jwt({ token: device1 })).rejects.toThrow()
      await expect(authOptions.callbacks.jwt({ token: device2 })).rejects.toThrow()
      await expect(issue(user)).rejects.toThrow('Credentials changed')
      expect(await credentials(address)).toBeNull()
      expect((await credentials(address, nextPassword)).id).toBe(user.id)
    }, 25_000)

    test('legacy verification preserves ownership and expired codes are rejected', async () => {
      const expiredEmail = email('expired')
      expect((await send(auth.register, { email: expiredEmail })).status).toBe(202)
      await sendAccountEmails()
      const expired = readCode(expiredEmail, 'Verify your email')
      await prisma.authToken.updateMany({ where: { email: expiredEmail }, data: { expiresAt: new Date(0) } })
      expect((await send(auth.verify, { email: expiredEmail, code: expired, password })).status).toBe(400)

      expect(await credentials(legacyEmail, 'incorrect')).toBeNull()
      expect(await prisma.authEmailJob.count({ where: { token: { email: legacyEmail } } })).toBe(0)
      await expect(credentials(legacyEmail)).rejects.toThrow('AccountVerificationRequired')
      await sendAccountEmails()
      const token = readLink(legacyEmail, 'Verify your existing account')
      expect((await send(auth.verify, { token, password: 'incorrect', legacy: true })).status).toBe(400)
      expect((await send(auth.verify, { token, password, legacy: true })).status).toBe(200)
      const user = await credentials(legacyEmail)
      expect(user.id).toBe(legacyId)
      await viewer(await issue(user))
      expect((await (await dashboard.GET()).json()).teams).toEqual([{ id: away, name: 'Smoke Away' }])
    }, 15_000)

    test('resending replaces a code and five incorrect guesses lock the active code', async () => {
      const address = email('resend')
      const request = { email: address }
      expect((await send(auth.register, request)).status).toBe(202)
      await sendAccountEmails()
      const first = readCode(address, 'Verify your email')
      await prisma.authToken.updateMany({ where: { email: address }, data: { createdAt: new Date(Date.now() - 61_000) } })
      expect((await send(auth.register, request)).status).toBe(202)
      await sendAccountEmails()
      const current = readCode(address, 'Verify your email')
      expect(current).not.toBe(first)

      for (let attempt = 0; attempt < 5; attempt++) {
        const rejected = await send(auth.verify, { email: address, code: first, password })
        expect(rejected.status).toBe(400)
        expect(await rejected.json()).toEqual({ error: 'invalidCode' })
      }
      const active = await prisma.authToken.findFirst({ where: { email: address, consumedAt: null } })
      expect(active).toMatchObject({ codeHash: expect.stringMatching(/^[a-f0-9]{64}$/), failedAttempts: 5 })
      expect((await send(auth.verify, { email: address, code: current, password })).status).toBe(429)
    }, 15_000)

    test('competition and local season identities prevent cross-league reads', async () => {
      for (const route of [matches, teams, standings]) {
        for (const competition of ['UNKNOWN', 'PD']) {
          const response = await route.GET(new NextRequest(`${app}/api/test?seasonId=${season.id}`), {
            params: Promise.resolve({ competition }),
          })
          expect(response.status).toBe(404)
          expect((await response.json()).error).toMatch(/Unsupported competition|does not belong/)
        }
      }
    })

    test('older events and retries do not regress the fixture or its score', async () => {
      const update = (status, date, score) => ({
        match_id: fixtureId, status, minute: status === 'FINISHED' ? 90 : 50,
        fetched_at: new Date().toISOString(), provider_updated_at: date, score_id: randomUUID(),
        home_goals: score, away_goals: 0, winner: 'HOME',
      })
      const apply = (data) => prisma.$queryRaw`SELECT public.apply_live_match_updates(${JSON.stringify([data])}::jsonb,
        clock_timestamp()) AS result`
      const live = update('IN_PLAY', '2026-11-29T23:50:00Z', 1)
      const final = update('FINISHED', '2026-11-30T00:30:00Z', 2)
      await apply(live)
      expect((await prisma.match.findUnique({ where: { id: fixtureId } })).status).toBe('IN_PLAY')
      await Promise.all([apply(final), apply(live)])
      await apply(final)
      const match = await prisma.match.findUnique({ where: { id: fixtureId }, include: { score: true } })
      expect(match).toMatchObject({ status: 'FINISHED', providerUpdatedAt: new Date(final.provider_updated_at),
        score: { homeTeamGoals: 2, awayTeamGoals: 0 } })
      expect(match.providerFetchedAt).toBeInstanceOf(Date)
      expect(await prisma.liveFeedState.findUnique({ where: { id: 1 } })).not.toBeNull()
    })

    test('the scheduled fixture importer inserts matches and replaces standings idempotently', async () => {
      const startDate = '2026-07-01'
      const endDate = '2027-06-01'
      const laterKickoff = new Date(Date.now() + 24 * 3600_000).toISOString()
      const fixture = {
        id: newFixtureId, status: 'TIMED', lastUpdated: '2026-12-01T12:00:00Z',
        utcDate: laterKickoff, homeTeam: { id: home }, awayTeam: { id: away },
      }
      const standingsRow = {
        team: { id: home }, position: 1, playedGames: 2, won: 2, draw: 0, lost: 0,
        points: 6, goalsFor: 5, goalsAgainst: 0, goalDifference: 5,
      }
      const fixtures = [fixture, { ...fixture, id: fixtureId }]
      const paths = new Map([
        ['/competitions/BL1', { id: leagueId, name: 'Bundesliga', currentSeason: { startDate, endDate } }],
        ['/competitions/BL1/teams?season=2026', { teams: [
          { id: home, name: 'Smoke Home', shortName: 'H' }, { id: away, name: 'Smoke Away', shortName: 'A' },
        ] }],
        ['/competitions/BL1/matches?season=2026', { matches: fixtures }],
        ['/competitions/BL1/standings?season=2026', { standings: [{ type: 'TOTAL', table: [standingsRow] }] }],
      ])
      const provider = createServer((request, response) => {
        const body = paths.get(request.url)
        response.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify(body ?? {}))
      })
      await new Promise((done) => provider.listen(0, '127.0.0.1', done))
      const cwd = resolve(__dirname, '../../../packages/database')
      try {
        const runImport = () => promisify(execFile)('./node_modules/.bin/tsx',
          ['scripts/sync-current.ts', '--competition=BL1', '--season=2026', '--require-standings'], {
            cwd, timeout: 15_000, env: { ...process.env, FOOTBALL_DATA_API_KEY: 'smoke-only',
              FOOTBALL_DATA_API_URL: `http://127.0.0.1:${provider.address().port}` },
          })
        expect(await prisma.match.findUnique({ where: { id: newFixtureId } })).toBeNull()
        await runImport()

        const response = await matches.GET(new NextRequest(`${app}/api/competitions/BL1/matches?seasonId=${season.id}`), {
          params: Promise.resolve({ competition: 'BL1' }),
        })
        expect(response.status).toBe(200)
        expect((await response.json()).matches).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: newFixtureId, utcDate: laterKickoff }),
          expect.objectContaining({ id: fixtureId, utcDate: laterKickoff }),
        ]))

        await runImport()
        expect(await prisma.match.count({ where: { id: newFixtureId, leagueId, seasonId: season.id } })).toBe(1)
        expect(await prisma.match.findUnique({ where: { id: fixtureId } })).toMatchObject({
          status: 'TIMED', utcDate: new Date(laterKickoff),
        })
        expect(await prisma.standing.count({ where: { seasonId: season.id, teamId: home, points: 6 } })).toBe(1)
      } finally {
        await new Promise((done) => provider.close(done))
      }
    }, 35_000)

    test('Compare supports shared data and reports when common data is missing', async () => {
      const request = new NextRequest(`${app}/api/persons/compare?p1=${firstPlayer}&p2=${secondPlayer}`)
      let response = await compare.GET(request)
      expect(await response.json()).toMatchObject({ metricsAvailable: false, verdict: null })
      await prisma.playerSeasonSnapshot.createMany({ data: [
        { playerId: firstPlayer, teamId: home, seasonId: season.id, metrics: { shotsPer90: 1.5 } },
        { playerId: secondPlayer, teamId: away, seasonId: season.id, metrics: { shotsPer90: 0.5 } },
      ] })
      response = await compare.GET(request)
      expect(await response.json()).toMatchObject({ metricsAvailable: true, statsSeason: season.year })
    })
  })
}
