const { createECDH, generateKeyPairSync, randomBytes, randomUUID } = require('node:crypto')
const { execFile } = require('node:child_process')
const { mkdtemp, readFile, rm } = require('node:fs/promises')
const { createServer } = require('node:http')
const { Agent, createServer: createHttpsServer } = require('node:https')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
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
  const password = 'mosslope'
  const nextPassword = 'ricehill'
  const compromisedPassword = 'password'
  const compromisedDigest = '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8'
  const origin = { origin: app, 'content-type': 'application/json' }

  describe('PostgreSQL smoke checks', () => {
    const database = new URL(process.env.DATABASE_URL)
    if (!['127.0.0.1', 'localhost'].includes(database.hostname) || !/^\/ci(?:_[a-z]+)?$/.test(database.pathname)) {
      throw new Error('Use the dedicated localhost PostgreSQL database named ci or ci_<suffix>')
    }
    const prisma = require('@app/database/src/client').default
    const { createPrismaClient } = require('@app/database/src/create-client')
    const rolePassword = randomBytes(32).toString('hex')
    const roleUrl = (role) => {
      const url = new URL(database)
      url.username = role
      url.password = rolePassword
      return url.href
    }
    const runtime = createPrismaClient(roleUrl('football_web'))
    const importer = createPrismaClient(roleUrl('football_ingest'))
    jest.doMock('@app/database/src/client', () => ({ __esModule: true, default: runtime }))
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
    const profile = require('@/app/api/account/profile/route')
    const matchPrediction = require('@/app/api/predictions/matches/[matchId]/route')
    const predictionHistory = require('@/app/api/predictions/history/route')
    const stats = require('@/app/api/platform-stats/route')
    const administration = require('@/app/api/admin/route')
    const accountAction = require('@/app/api/admin/users/[userId]/route')
    const adminMfa = require('@/app/api/admin/mfa/route').POST
    const { encryptAdminSecret } = require('@app/database/src/admin-totp')
    const { authenticator } = require(require.resolve('otplib', { paths: [resolve(__dirname, '../../../packages/database')] }))
    const { reserveRequestBudget } = require('@/lib/request-budget')
    const { reserveAccountAttempt, recordRegistrationVolume } = require('@/lib/login-rate-limit')
    const push = require('@/app/api/push/subscription/route')
    const transportPath = require.resolve('web-push', { paths: [resolve(__dirname, '../../../packages/database')] })
    jest.doMock(transportPath, () => ({ sendNotification: jest.fn() }))
    const { sendNotification } = require(transportPath)
    const dispatcher = require('@/app/api/internal/push/route')
    const compare = require('@/app/api/persons/compare/route')
    const scouting = require('@/app/api/teams/[teamId]/scouting/route')
    const matches = require('@/app/api/competitions/[competition]/matches/route')
    const teams = require('@/app/api/competitions/[competition]/teams/route')
    const standings = require('@/app/api/competitions/[competition]/standings/route')
    const storedFetch = global.fetch
    const outbox = []
    const email = (label) => `${label}-${randomUUID()}@example.com`
    const leagueId = 2021
    const home = 1_990_410
    const away = 1_990_411
    const fixtureId = 1_990_412
    const newFixtureId = 1_990_415
    const oldFixtureId = 1_990_416
    const pushFixtureId = 1_990_419
    const dashboardFixtureIds = Array.from({ length: 15 }, (_, index) => 1_990_430 + index)
    const dashboardOtherFixture = 1_990_446
    const dashboardOtherTeam = 1_990_447
    const scoutingFixtureIds = [1_990_450, 1_990_451]
    const firstPlayer = 1_990_413
    const secondPlayer = 1_990_414
    const ambiguousPlayer = 1_990_417
    const optaPlayer = 1_990_418
    const pushEndpoint = 'https://fcm.googleapis.com/fcm/send/test-smoke'
    const teamContext = { params: Promise.resolve({ teamId: String(home) }) }
    let season
    let oldSeason
    let legacyId
    let legacyEmail

    const send = (handler, body, headers = origin) => handler(new Request(app, {
      method: 'POST', headers, body: JSON.stringify(body),
    }))
    const credentials = (address, secret = password) =>
      authOptions.providers[0].options.authorize({ email: address, password: secret }, { headers: {} })
    const issue = async (user) => authOptions.callbacks.jwt({ token: {}, user })
    async function provisionAdmin(user) {
      const secret = authenticator.generateSecret(20)
      await prisma.adminMfa.create({ data: { userId: user.id, encryptedSecret: encryptAdminSecret(user.id, secret) } })
      return secret
    }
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
      await prisma.$executeRawUnsafe(`ALTER ROLE football_web LOGIN PASSWORD '${rolePassword}'`)
      await prisma.$executeRawUnsafe(`ALTER ROLE football_ingest LOGIN PASSWORD '${rolePassword}'`)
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
        ADMIN_MFA_KEY: randomBytes(32).toString('hex'),
      })
      global.fetch = jest.fn(async (url, options) => {
        if (String(url).startsWith('https://api.pwnedpasswords.com/range/')) {
          if (String(url).endsWith(`/${compromisedDigest.slice(0, 5)}`)) {
            return new Response(`${compromisedDigest.slice(5)}:1`)
          }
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
        where: { id: leagueId }, update: {}, create: { id: leagueId, name: 'Premier League', country: 'England' },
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
        { id: secondPlayer, name: 'Smoke Player Two', position: 'FORWARD' },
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
        await prisma.match.deleteMany({ where: { id: { in: [fixtureId, newFixtureId, oldFixtureId, pushFixtureId, ...dashboardFixtureIds, dashboardOtherFixture, ...scoutingFixtureIds] } } })
        await prisma.standing.deleteMany({ where: { teamId: { in: [home, away] } } })
        await prisma.teamSeason.deleteMany({ where: { teamId: { in: [home, away] } } })
        await prisma.player.deleteMany({ where: { id: { in: [firstPlayer, secondPlayer, ambiguousPlayer, optaPlayer] } } })
        if (oldSeason) await prisma.season.delete({ where: { id: oldSeason.id } })
        await prisma.team.deleteMany({ where: { id: { in: [home, away, dashboardOtherTeam] } } })
      } finally {
        await runtime.$disconnect()
        await importer.$disconnect()
        await prisma.$executeRaw`ALTER ROLE football_web NOLOGIN PASSWORD NULL`
        await prisma.$executeRaw`ALTER ROLE football_ingest NOLOGIN PASSWORD NULL`
        await prisma.$disconnect()
      }
    })

    test('PitchAPI registration rolls back an expired transaction and retries without duplicate appearances', async () => {
      const { registerPitchIdentity } = require('../../../packages/database/scripts/pitch-api-player-identity')
      const player = { name: 'Retry Forward', pitchApiId: 'p_retry123', position: 'FORWARD' }
      const alias = { sourceId: 'p_alias123', name: 'Retry Alias' }
      const fixture = await prisma.match.create({
        data: { id: 1_990_452, utcDate: new Date('2026-12-31T12:00:00Z'), status: 'FINISHED',
          leagueId, seasonId: season.id, homeTeamId: home, awayTeamId: away },
        include: { homeTeam: true, awayTeam: true, score: true },
      })
      const where = { pitchApiId: player.pitchApiId }
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        // Shorten only the first real transaction and let it expire after all writes.
        const db = { $transaction: jest.fn()
          .mockImplementationOnce(run => importer.$transaction(async tx => {
            expect(await run(tx)).toMatchObject(where)
            await new Promise(resolve => setTimeout(resolve, 1100))
            await tx.$queryRaw`SELECT 1`
          }, { timeout: 1000 }))
          .mockImplementation(async (run, options) => {
            expect(await prisma.player.count({ where })).toBe(0)
            return importer.$transaction(run, options)
          }) }
        const saved = await registerPitchIdentity(db, fixture, home, { player, alias }, true)
        expect(db.$transaction).toHaveBeenCalledTimes(2)
        expect(saved).toMatchObject({ ...where, pitchApiAliases: [alias], teams: [{ teamId: home }] })
        expect(await prisma.player.findMany({ where })).toMatchObject([player])
        expect(await prisma.playerTeam.count({ where: { playerId: saved.id } })).toBe(1)
      } finally {
        warn.mockRestore()
        await prisma.player.deleteMany({ where })
        await prisma.match.delete({ where: { id: fixture.id } })
      }
    }, 15_000)

    test('browser grants and restricted backend database roles enforce their boundaries', async () => {
      const [role] = await runtime.$queryRaw`SELECT current_user AS name,
        rolbypassrls AS bypass, rolcreaterole AS admin, rolsuper AS superuser
        FROM pg_roles WHERE rolname = current_user`
      expect(role).toEqual({ name: 'football_web', bypass: false, admin: false, superuser: false })
      expect(await runtime.user.findUnique({ where: { id: legacyId } })).not.toBeNull()
      expect(await importer.match.findUnique({ where: { id: fixtureId } })).not.toBeNull()
      await expect(runtime.match.updateMany({ where: { id: fixtureId }, data: { winProbKey: null } })).resolves.toEqual({ count: 1 })
      await expect(runtime.$executeRaw`UPDATE matches SET "rawData" = NULL WHERE false`).rejects.toThrow(/denied/)
      await expect(importer.user.count()).rejects.toThrow(/denied/)
      await expect(importer.$executeRaw`DELETE FROM matches WHERE id = ${fixtureId}`).rejects.toThrow(/denied/)
      await expect(runtime.$executeRaw`UPDATE star_transactions SET amount = 0 WHERE false`).rejects.toThrow(/denied/)
      await expect(runtime.$queryRaw`SELECT * FROM _prisma_migrations`).rejects.toThrow(/denied/)
      await expect(runtime.$executeRaw`CREATE TABLE public.runtime_forbidden (id integer)`).rejects.toThrow(/denied/)
      const [browser] = await prisma.$queryRaw`SELECT count(*)::integer AS exposed FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN pg_roles r
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'live_match_updates'
          AND r.rolname IN ('anon', 'authenticated')
          AND (NOT c.relrowsecurity OR has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))`
      expect(browser.exposed).toBe(0)
      const [live] = await prisma.$queryRaw`SELECT has_table_privilege('anon', 'public.live_match_updates', 'SELECT') AS read,
        has_table_privilege('authenticated', 'public.live_match_updates', 'INSERT,UPDATE,DELETE') AS write`
      expect(live).toEqual({ read: true, write: false })
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`CREATE TABLE public.default_acl_probe (id integer)`
        await tx.$executeRaw`CREATE SEQUENCE public.default_acl_probe_seq`
        await tx.$executeRaw`CREATE FUNCTION public.default_acl_probe_fn() RETURNS integer LANGUAGE sql AS 'SELECT 1'`
        const [grants] = await tx.$queryRaw`SELECT count(*)::integer AS exposed FROM pg_roles
          WHERE rolname IN ('anon', 'authenticated') AND (
            has_table_privilege(oid, 'public.default_acl_probe', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            OR has_sequence_privilege(oid, 'public.default_acl_probe_seq', 'USAGE,SELECT,UPDATE')
            OR has_function_privilege(oid, 'public.default_acl_probe_fn()', 'EXECUTE'))`
        expect(grants.exposed).toBe(0)
        await tx.$executeRaw`DROP FUNCTION public.default_acl_probe_fn()`
        await tx.$executeRaw`DROP SEQUENCE public.default_acl_probe_seq`
        await tx.$executeRaw`DROP TABLE public.default_acl_probe`
      })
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
      const tooShort = await send(auth.verify, { ...confirmation, password: password.slice(0, 7) })
      expect(tooShort.status).toBe(400)
      expect(await tooShort.json()).toEqual({ error: 'invalidPasswordLength' })
      const redemptions = await Promise.all([send(auth.verify, confirmation), send(auth.verify, confirmation)])
      expect(redemptions.map((response) => response.status).sort()).toEqual([200, 400])
      const success = redemptions.find((response) => response.ok)
      expect(await success.json()).toEqual({ email: address, callbackPath: `/matches/${fixtureId}` })
      expect(await prisma.user.count({ where: { normalizedEmail: address } })).toBe(1)
      expect((await send(auth.register, { email: address })).status).toBe(202)
      expect(await prisma.authEmailJob.count()).toBe(0)
      expect(await prisma.user.findUnique({ where: { normalizedEmail: address }, select: { stars: true } })).toEqual({ stars: 5 })

      const user = await credentials(address.toUpperCase())
      const device1 = await issue(user)
      const device2 = await issue(user)
      await viewer(null)
      expect((await dashboard.GET()).status).toBe(401)
      await viewer(device1)
      expect((await stats.GET()).status).toBe(403)
      expect((await favorite.PUT(new Request(app, { method: 'PUT' }), teamContext)).status).toBe(200)
      const newDashboard = await (await dashboard.GET()).json()
      expect(newDashboard.stars).toBe(5)
      expect(newDashboard.teams).toEqual([
        { id: home, name: 'Smoke Home', shortName: 'H', crest: null, standing: null },
      ])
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

      await prisma.user.update({ where: { id: user.id }, data: { stars: 2 } })
      expect((await send(auth.forgot, { email: address })).status).toBe(202)
      expect((await send(auth.forgot, { email: email('unknown') })).status).toBe(202)
      await sendAccountEmails()
      const reset = { email: address, code: readCode(address, 'Reset your password'), password: nextPassword }
      const compromised = await send(auth.reset, { ...reset, password: compromisedPassword })
      expect(compromised.status).toBe(400)
      expect(await compromised.json()).toEqual({ error: 'invalidPassword' })
      expect((await send(auth.reset, reset)).status).toBe(200)
      expect((await send(auth.reset, reset)).status).toBe(400)
      expect(await prisma.pushSubscription.findUnique({ where: { endpoint: pushEndpoint } })).toBeNull()
      await expect(authOptions.callbacks.jwt({ token: device1 })).rejects.toThrow()
      await expect(authOptions.callbacks.jwt({ token: device2 })).rejects.toThrow()
      await expect(issue(user)).rejects.toThrow('Credentials changed')
      expect(await credentials(address)).toBeNull()
      expect((await credentials(address, nextPassword)).id).toBe(user.id)
      expect(await prisma.user.findUnique({ where: { id: user.id }, select: { stars: true } })).toEqual({ stars: 2 })
    }, 25_000)

    test('a display name uses the signed-in account and can change only once per rolling week', async () => {
      const user = await prisma.user.create({ data: { email: email('profile'), username: 'legacy-profile-name', emailVerified: new Date() } })
      const change = (displayName, headers = origin) => profile.PATCH(new Request(app + '/api/account/profile', {
        method: 'PATCH', headers, body: JSON.stringify({ displayName }),
      }))
      await viewer(null)
      expect((await change('An')).status).toBe(401)
      await viewer(await issue(user))
      expect((await (await dashboard.GET()).json()).profile).toEqual({ displayName: user.username, nextEditAt: null })
      expect((await change('   ')).status).toBe(400)
      expect((await change('An', { ...origin, origin: 'https://other.example' })).status).toBe(403)

      const edits = await Promise.all([change('Nguyễn An'), change('Minh Anh')])
      expect(edits.map(({ status }) => status).sort()).toEqual([200, 429])
      const { profile: saved } = await edits.find(({ ok }) => ok).json()
      expect(await edits.find(({ status }) => status === 429).json()).toEqual({ error: 'profileEditCooldown', profile: saved })
      expect(await (await change(saved.displayName)).json()).toEqual({ profile: saved })
      expect((await (await dashboard.GET()).json()).profile).toEqual(saved)

      await prisma.user.update({ where: { id: user.id }, data: { profileUpdatedAt: new Date(Date.now() - 7 * 86_400_000) } })
      expect((await change('Mai An')).status).toBe(200)
    })

    test('dashboard returns a group for each followed club with independent fixture pagination', async () => {
      const user = await prisma.user.create({ data: { email: email('dashboard'), emailVerified: new Date() } })
      await viewer(await issue(user))
      await prisma.favorite.create({ data: { userId: user.id, entityType: 'TEAM', entityId: String(home) } })
      const utcDate = new Date(Date.now() + 3_600_000)
      await prisma.match.createMany({ data: dashboardFixtureIds.map((id) => ({
        id, utcDate, status: 'TIMED', leagueId, seasonId: season.id, homeTeamId: home, awayTeamId: away,
      })) })

      const first = await (await dashboard.GET()).json()
      expect(first.fixtureCount).toBe(15)
      expect(first.fixtures.map(({ id }) => id)).toEqual(dashboardFixtureIds.slice(0, 12))
      expect(first.fixturesByTeam[home].fixtureCount).toBe(15)
      expect(first.fixturesByTeam[home].fixtures.map(({ id }) => id)).toEqual(dashboardFixtureIds.slice(0, 4))
      const next = await (await dashboard.GET(new Request(`${app}/api/dashboard?${new URLSearchParams({ after: first.nextFixtureCursor })}`))).json()
      expect(next.fixtures.map(({ id }) => id)).toEqual(dashboardFixtureIds.slice(12))
      expect(next.nextFixtureCursor).toBeNull()
      await prisma.team.create({ data: { id: dashboardOtherTeam, name: 'Other followed club', shortName: 'Other' } })
      await prisma.match.create({ data: { id: dashboardOtherFixture, utcDate: new Date(+utcDate + 3600_000), status: 'TIMED',
        leagueId, seasonId: season.id, homeTeamId: dashboardOtherTeam, awayTeamId: away } })
      const filtered = new Request(`${app}/api/dashboard?team=${dashboardOtherTeam}`)
      expect((await dashboard.GET(filtered)).status).toBe(404)
      expect((await favorite.PUT(new Request(app, { method: 'PUT' }), { params: Promise.resolve({ teamId: String(dashboardOtherTeam) }) })).status).toBe(200)
      const updated = await (await dashboard.GET()).json()
      expect(updated.fixtureCount).toBe(16)
      expect(updated.fixturesByTeam[dashboardOtherTeam].fixtureCount).toBe(1)
      expect(updated.fixturesByTeam[dashboardOtherTeam].fixtures.map(({ id }) => id)).toEqual([dashboardOtherFixture])
      expect(updated.fixturesByTeam[home]).toEqual(first.fixturesByTeam[home])
      const homePage = await (await dashboard.GET(new Request(`${app}/api/dashboard?${new URLSearchParams({
        team: String(home), after: updated.fixturesByTeam[home].nextFixtureCursor,
      })}`))).json()
      expect(homePage.fixtures.map(({ id }) => id)).toEqual(dashboardFixtureIds.slice(4, 8))
      expect((await (await dashboard.GET(filtered)).json()).fixtures.map(({ id }) => id)).toEqual([dashboardOtherFixture])
      await prisma.match.deleteMany({ where: { id: { in: dashboardFixtureIds } } })
    })

    test('admin grants, concurrent picks, results and refunds charge and settle Stars exactly once', async () => {
      const user = await prisma.user.create({ data: { email: email('star-user'), emailVerified: new Date() } })
      const emptyUser = await prisma.user.create({ data: { email: email('star-empty'), emailVerified: new Date(), stars: 0 } })
      const admin = await prisma.user.create({ data: { email: email('star-admin'), emailVerified: new Date(), role: 'ADMIN' } })
      const [matchId, cancelledId] = dashboardFixtureIds
      await prisma.match.createMany({ data: [matchId, cancelledId].map((id) => ({
        id, utcDate: new Date(Date.now() + 3_600_000), status: 'TIMED', leagueId, seasonId: season.id, homeTeamId: home, awayTeamId: away,
      })) })
      const [userToken, adminToken] = await Promise.all([issue(user), issue(admin)])
      const requestId = randomUUID()
      const grant = () => accountAction.PATCH(new Request(app, {
        method: 'PATCH', headers: origin, body: JSON.stringify({ action: 'grant-stars', requestId, amount: 3 }),
      }), { params: Promise.resolve({ userId: user.id }) })
      const place = (body, id = matchId) => matchPrediction.PUT(new Request(app, {
        method: 'PUT', headers: origin, body: JSON.stringify(body),
      }), { params: Promise.resolve({ matchId: String(id) }) })
      const balance = async () => (await prisma.user.findUnique({ where: { id: user.id }, select: { stars: true } })).stars
      const history = (view, after) => predictionHistory.GET(new NextRequest(`${app}/api/predictions/history?${new URLSearchParams({ view, ...(after ? { after } : {}) })}`))

      await viewer(null)
      expect((await history('predictions')).status).toBe(401)
      await viewer(await issue(emptyUser))
      expect(await (await place({ prediction: 'HOME_WIN' })).json()).toEqual({ error: 'insufficientStars' })
      const freePick = { prediction: 'HOME_WIN', stake: 0 }
      const free = await Promise.all([place(freePick), place(freePick)])
      expect(free.map((response) => response.status)).toEqual([200, 200])
      expect(await free[0].json()).toMatchObject({ stars: 0, pick: { stake: 0, locked: true, outcome: 'pending' } })
      expect(await (await place({ ...freePick, stake: 1 })).json()).toEqual({ error: 'alreadyPlaced' })
      expect((await place({ mode: 'SCORE', homeGoals: 3, awayGoals: 1, stake: 0 })).status).toBe(200)
      expect((await place({ prediction: 'AWAY_WIN', stake: 0 }, cancelledId)).status).toBe(200)
      expect((await place({ prediction: 'HOME_WIN', stake: 2 }, cancelledId)).status).toBe(400)
      expect(await (await history('stars')).json()).toMatchObject({ stars: 0, entries: [] })
      await viewer(userToken)
      expect((await grant()).status).toBe(404)
      expect(await balance()).toBe(5)

      const duplicates = await Promise.all([place({ prediction: 'HOME_WIN' }), place({ prediction: 'HOME_WIN' })])
      expect(duplicates.map((r) => r.status)).toEqual([200, 200])
      expect(await balance()).toBe(4)
      expect(await (await place({ prediction: 'DRAW' })).json()).toEqual({ error: 'alreadyPlaced' })
      expect((await place({ mode: 'SCORE', homeGoals: 3, awayGoals: 1 })).status).toBe(200)
      expect(await balance()).toBe(3)
      expect((await place({ prediction: 'AWAY_WIN' }, cancelledId)).status).toBe(200)
      expect(await balance()).toBe(2)

      await prisma.$transaction(async (tx) => {
        await tx.match.update({ where: { id: matchId }, data: { status: 'FINISHED' } })
        await tx.matchScore.create({ data: { matchId, homeTeamGoals: 2, awayTeamGoals: 1, winner: 'HOME' } })
      })
      expect(await balance()).toBe(4)
      await prisma.match.update({ where: { id: cancelledId }, data: { status: 'CANCELLED' } })
      expect(await balance()).toBe(5)
      const ownHistory = await history('predictions')
      expect(ownHistory.headers.get('cache-control')).toBe('private, no-store')
      expect((await ownHistory.json()).entries).toHaveLength(3)
      expect((await (await dashboard.GET()).json()).predictions).toEqual(expect.arrayContaining([
        expect.objectContaining({ match: expect.objectContaining({ id: matchId }), mode: 'RESULT', correct: true, payout: 2, finalScore: { home: 2, away: 1 } }),
        expect.objectContaining({ match: expect.objectContaining({ id: matchId }), mode: 'SCORE', correct: false, payout: 0, finalScore: { home: 2, away: 1 } }),
        expect.objectContaining({ match: expect.objectContaining({ id: cancelledId }), correct: null, payout: 1, finalScore: null }),
      ]))
      await prisma.matchScore.update({ where: { matchId }, data: { homeTeamGoals: 3 } })
      expect(await balance()).toBe(5)
      await viewer(await issue(emptyUser))
      expect((await (await history('predictions')).json()).entries).toEqual(expect.arrayContaining([
        expect.objectContaining({ mode: 'RESULT', stake: 0, payout: null, correct: true, outcome: 'correct' }),
        expect.objectContaining({ mode: 'SCORE', stake: 0, payout: null, correct: false, outcome: 'incorrect' }),
        expect.objectContaining({ match: expect.objectContaining({ id: cancelledId }), stake: 0, payout: null, outcome: 'predictionCancelled' }),
      ]))
      expect(await (await history('stars')).json()).toMatchObject({ stars: 0, entries: [] })
      await viewer(adminToken)
      expect((await grant()).status).toBe(403)
      const adminSecret = await provisionAdmin(admin)
      expect((await send(adminMfa, { code: authenticator.generate(adminSecret) })).status).toBe(200)
      expect((await Promise.all([grant(), grant()])).map((r) => r.status)).toEqual([204, 204])
      expect(await balance()).toBe(8)
      await viewer(userToken)
      const ledger = await (await history('stars')).json()
      expect(ledger.stars).toBe(8)
      expect(ledger.entries.map(({ kind, amount }) => [kind, amount]).sort()).toEqual([
        ['INITIAL', 5], ['STAKE', -1], ['STAKE', -1], ['STAKE', -1], ['PAYOUT', 2], ['REFUND', 1], ['GRANT', 3],
      ].sort())
      expect(ledger.entries.reduce((sum, entry) => sum + entry.amount, 0)).toBe(ledger.stars)
      await Promise.all(Array.from({ length: 30 }, () => reserveRequestBudget(`prediction-write:${user.id}`, 30, 60)))
      const rateLimited = await place({ prediction: 'HOME_WIN' })
      expect(rateLimited.status).toBe(429)
      expect(rateLimited.headers.get('retry-after')).toBe('60')
      expect(await balance()).toBe(ledger.stars)
      await prisma.match.deleteMany({ where: { id: { in: [matchId, cancelledId] } } })
      expect((await (await history('stars')).json()).entries).toHaveLength(7)
    })

    test('Star revocations are idempotent and the balance cap preserves match settlement and ledger totals', async () => {
      const { MAX_STAR_BALANCE: cap } = require('@/lib/admin')
      const user = await prisma.user.create({ data: { email: email('star-cap'), emailVerified: new Date(), stars: cap - 1 } })
      const admin = await prisma.user.create({ data: { email: email('star-revoke-admin'), emailVerified: new Date(), role: 'ADMIN' } })
      const adminToken = await issue(admin)
      const userToken = await issue(user)
      const matchId = 1_990_650
      await prisma.match.create({ data: {
        id: matchId, utcDate: new Date(Date.now() + 3_600_000), status: 'TIMED',
        leagueId, seasonId: season.id, homeTeamId: home, awayTeamId: away,
      } })
      const adjust = (action, amount, requestId = randomUUID()) => accountAction.PATCH(new Request(app, {
        method: 'PATCH', headers: origin, body: JSON.stringify({ action, amount, requestId }),
      }), { params: Promise.resolve({ userId: user.id }) })
      const balance = async () => (await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { stars: true } })).stars

      try {
        await viewer(adminToken)
        expect((await adjust('revoke-stars', 1)).status).toBe(403)
        const secret = await provisionAdmin(admin)
        expect((await send(adminMfa, { code: authenticator.generate(secret) })).status).toBe(200)

        const grants = await Promise.all([adjust('grant-stars', 1), adjust('grant-stars', 1)])
        expect(grants.map(({ status }) => status).sort()).toEqual([204, 409])
        expect(await balance()).toBe(cap)

        const requestId = randomUUID()
        const revocations = await Promise.all([adjust('revoke-stars', 2, requestId), adjust('revoke-stars', 2, requestId)])
        expect(revocations.map(({ status }) => status)).toEqual([204, 204])
        expect((await adjust('grant-stars', 2, requestId)).status).toBe(409)
        expect((await adjust('revoke-stars', cap - 1)).status).toBe(409)
        expect(await balance()).toBe(cap - 2)

        await viewer(userToken)
        const pick = await matchPrediction.PUT(new Request(app, {
          method: 'PUT', headers: origin, body: JSON.stringify({ prediction: 'HOME_WIN' }),
        }), { params: Promise.resolve({ matchId: String(matchId) }) })
        expect(pick.status).toBe(200)
        await viewer(adminToken)
        expect((await adjust('grant-stars', 3)).status).toBe(204)
        await prisma.match.update({ where: { id: matchId }, data: { status: 'FINISHED' } })
        await prisma.matchScore.create({ data: { matchId, homeTeamGoals: 2, awayTeamGoals: 1, winner: 'HOME' } })
        expect(await balance()).toBe(cap)
        expect(await prisma.prediction.findFirst({ where: { matchId, userId: user.id } })).toMatchObject({ correct: true, payout: 2 })

        expect((await adjust('revoke-stars', cap)).status).toBe(204)
        expect((await adjust('revoke-stars', 1)).status).toBe(409)
        expect(await balance()).toBe(0)
        const entries = await prisma.starTransaction.findMany({ where: { userId: user.id } })
        expect(entries.filter(({ eventKey }) => eventKey === `revoke:${requestId}`)).toEqual([
          expect.objectContaining({ kind: 'ADJUSTMENT', amount: -2 }),
        ])
        expect(entries.reduce((sum, { amount }) => sum + amount, 0)).toBe(0)
      } finally {
        await prisma.match.delete({ where: { id: matchId } })
      }
    })

    test('personal prediction and Star history paginate without exposing another account or losing wallet movements', async () => {
      const owner = await prisma.user.create({ data: { email: email('history-owner'), emailVerified: new Date() } })
      const other = await prisma.user.create({ data: { email: email('history-other'), emailVerified: new Date() } })
      const ids = Array.from({ length: 23 }, (_, index) => 1_990_600 + index)
      const createdAt = new Date()
      await prisma.match.createMany({ data: ids.map(id => ({ id, utcDate: new Date(Date.now() + 3_600_000), status: 'TIMED', leagueId, seasonId: season.id, homeTeamId: home, awayTeamId: away })) })
      try {
        await prisma.prediction.createMany({ data: ids.map((matchId, index) => ({
          userId: index === 22 ? other.id : owner.id, matchId, prediction: 'DRAW', confidence: 0, createdAt, lockedAt: createdAt,
        })) })
        await prisma.$transaction(async tx => {
          await tx.starGrant.createMany({ data: Array.from({ length: 22 }, () => ({ id: randomUUID(), userId: owner.id, amount: 1 })) })
          await tx.user.update({ where: { id: owner.id }, data: { stars: { increment: 22 } } })
        })
        await viewer(await issue(owner))
        const history = (view, after) => predictionHistory.GET(new NextRequest(`${app}/api/predictions/history?${new URLSearchParams({ view, ...(after ? { after } : {}) })}`))
        const first = await (await history('predictions')).json()
        const second = await (await history('predictions', first.nextCursor)).json()
        expect(first.entries).toHaveLength(20)
        expect(second.entries).toHaveLength(2)
        expect(second.nextCursor).toBeNull()
        expect(new Set([...first.entries, ...second.entries].map(entry => entry.match.id))).toEqual(new Set(ids.slice(0, 22)))
        const firstStars = await (await history('stars')).json()
        const restStars = await (await history('stars', firstStars.nextCursor)).json()
        expect(firstStars.entries).toHaveLength(20)
        expect(restStars.entries).toHaveLength(3)
        expect([...firstStars.entries, ...restStars.entries].reduce((sum, entry) => sum + entry.amount, 0)).toBe(27)
        await viewer(await issue(other))
        expect((await history('predictions', first.nextCursor)).status).toBe(400)
        expect((await (await history('stars')).json()).entries).toEqual([expect.objectContaining({ kind: 'INITIAL', amount: 5 })])
      } finally {
        await prisma.match.deleteMany({ where: { id: { in: ids } } })
      }
    })

    test('administration rejects unauthorized users, revokes accounts, and preserves an administrator in concurrent writes', async () => {
      async function createAccount(label, role) {
        const address = email(label)
        return prisma.user.create({ data: { email: address, normalizedEmail: address, emailVerified: new Date(), role } })
      }
      const admin = await createAccount('manage-admin', 'ADMIN')
      const account = await createAccount('manage-user', 'USER')
      const adminToken = await issue(admin)
      const accountToken = await issue(account)
      const list = (suffix) => administration.GET(new NextRequest(`${app}/api/admin?${suffix}`))
      const change = (id, body) => accountAction.PATCH(new Request(app, {
        method: 'PATCH', headers: origin, body: JSON.stringify(body),
      }), { params: Promise.resolve({ userId: id }) })
      const promote = { action: 'role', expectedRole: 'USER', role: 'ADMIN' }
      const demote = { action: 'role', expectedRole: 'ADMIN', role: 'USER' }

      await viewer(null)
      const guest = await list('view=users')
      expect(guest.status).toBe(404)
      expect(await guest.json()).toEqual({ error: 'Not found' })
      const initialSession = await viewer(accountToken)
      expect(initialSession.adminPath).toBeUndefined()
      expect((await list('view=users')).status).toBe(404)
      expect((await change(account.id, promote)).status).toBe(404)
      const endpoint = 'https://fcm.googleapis.com/fcm/send/smoke-admin-session'
      expect((await push.PUT(new Request(app, {
        method: 'PUT', headers: origin,
        body: JSON.stringify({ endpoint, keys: { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) }, locale: 'en' }),
      }))).status).toBe(200)

      const adminSession = await viewer(adminToken)
      expect(adminSession.adminPath).toBe('/admin')
      expect((await list('view=users')).status).toBe(403)
      expect((await change(account.id, promote)).status).toBe(403)
      const secret = await provisionAdmin(admin)
      const code = authenticator.generate(secret)
      expect((await send(adminMfa, { code, extra: 'x'.repeat(160) })).status).toBe(413)
      expect((await send(adminMfa, { code: code === '000000' ? '000001' : '000000' })).status).toBe(403)
      const verified = await send(adminMfa, { code })
      expect(verified.status).toBe(200)
      expect(verified.headers.get('cache-control')).toBe('private, no-store')
      const { expiresAt } = await verified.json()
      const otherSession = await viewer(await issue(admin))
      expect(otherSession.sessionId).not.toBe(adminSession.sessionId)
      expect((await send(adminMfa, { code })).status).toBe(403)
      expect((await change(account.id, promote)).status).toBe(403)
      await viewer(adminToken)
      await prisma.session.update({ where: { id: adminSession.sessionId }, data: { adminVerifiedUntil: new Date(0) } })
      expect((await change(account.id, promote)).status).toBe(403)
      await prisma.session.update({ where: { id: adminSession.sessionId }, data: { adminVerifiedUntil: new Date(expiresAt) } })
      const response = await list(`view=users&role=USER&q=${encodeURIComponent(account.email)}`)
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      expect(await response.json()).toEqual({
        rows: [{ id: account.id, email: account.email, role: 'USER', username: null, verified: true,
          createdAt: account.createdAt.toISOString(), activeSessions: 1, stars: 5 }], hasMore: false,
      })
      expect((await list('view=users&page=-1')).status).toBe(400)
      expect((await change(admin.id, demote)).status).toBe(409)
      expect((await change(account.id, demote)).status).toBe(409)
      expect((await change(account.id, promote)).status).toBe(204)
      expect(await prisma.session.findUnique({ where: { id: initialSession.sessionId } })).toBeNull()
      expect(await prisma.pushSubscription.findUnique({ where: { endpoint } })).toBeNull()

      const promoted = await prisma.user.findUniqueOrThrow({ where: { id: account.id } })
      expect(promoted.role).toBe('ADMIN')
      const promotedSecret = await provisionAdmin(promoted)
      const firstAdminToken = await issue(promoted)
      const firstSession = await viewer(firstAdminToken)
      await viewer(adminToken)
      expect((await change(account.id, { action: 'revoke-sessions' })).status).toBe(204)
      expect(await prisma.session.findUnique({ where: { id: firstSession.sessionId } })).toBeNull()

      const secondAdminToken = await issue(promoted)
      const secondSession = await viewer(secondAdminToken)
      expect((await send(adminMfa, { code: authenticator.generate(promotedSecret) })).status).toBe(200)
      nextAuth.getServerSession.mockResolvedValueOnce(adminSession).mockResolvedValueOnce(secondSession)
      const outcomes = await Promise.all([change(account.id, demote), change(admin.id, demote)])
      expect(outcomes.map((item) => item.status).sort()).toEqual([204, 403])
      expect(await prisma.user.count({ where: { id: { in: [admin.id, account.id] }, role: 'ADMIN' } })).toBe(1)
    })

    test('PitchAPI refresh shares one live snapshot, then retries missing coordinates after full time', async () => {
      const { readPitchLive } = require('@app/database/src/pitch-api-live')
      const { refreshPitchMatches } = require('@/services/pitch-match-refresh.service')
      const worker = require('@/app/api/internal/pitch-match-refresh/route')
      const providerEvents = require('@/app/api/matches/[id]/provider-events/route')
      const stats = require('@/app/api/matches/[id]/stats/route')
      const shots = require('@/app/api/matches/[id]/shots/route')
      const matchId = 1_990_499
      const now = new Date()
      const kickoff = new Date(+now - 100 * 60_000)
      const provider = { id: 'm_smoke', time_utc: kickoff.toISOString(), home_team: { id: 't_home', name: 'Smoke Home' },
        away_team: { id: 't_away', name: 'Smoke Away' }, score_home: 1, score_away: 0 }
      const player = { id: 'p_example', name: 'Smoke Player One' }
      let shotRequests = 0
      const originalFetch = global.fetch
      const remote = jest.fn(async url => {
        const data = {
          '/v1/leagues': { leagues: [{ id: 'l_pl', name: 'Premier League', country_code: 'ENG', seasons: ['2027/2028'] }] },
          '/v1/leagues/l_pl/matches': { league: { id: 'l_pl', season: '2027/2028' }, matches: [provider] },
          '/v1/matches/m_smoke/live': { ...provider, live: true, status: 'started', match_id: provider.id, fetched_at: now.toISOString(),
            events: [{ type: 'goal', team_id: 't_home', minute: 10, added: 0, player: { player_id: player.id, name: player.name } }],
            stats: [{ key: 'total_shots', home: '4', away: '0' }, { key: 'shots_on_target', home: '2', away: '0' }] },
          '/v1/matches/m_smoke/events': { match_id: provider.id,
            events: [{ event_type: 'goal', team_id: 't_home', minute: 10, player }] },
        }
        if (url.pathname === '/v1/matches/m_smoke/shots') {
          const values = ++shotRequests === 1 ? [] : [{ id: 's_example', player, team_id: 't_home',
            x: 94.5, y: 34, event_type: 'Goal', minute: 10, expected_goals: 0.3 }]
          return Response.json({ data: { match_id: provider.id, periods: [{ period: 'FirstHalf', shots: values }] } })
        }
        if (!data[url.pathname]) throw new Error(`Unexpected PitchAPI path ${url.pathname}`)
        return Response.json({ data: data[url.pathname] })
      })
      const context = { params: Promise.resolve({ id: String(matchId) }) }
      const request = new NextRequest(app)
      const currentSeason = await prisma.season.create({ data: { leagueId, year: 2027,
        startDate: new Date('2027-07-01'), endDate: new Date('2028-06-01'), isCurrent: true } })
      global.fetch = remote
      try {
        expect((await worker.POST(new Request(app, { method: 'POST' }))).status).toBe(401)
        await prisma.match.create({ data: { id: matchId, utcDate: kickoff, status: 'IN_PLAY', leagueId,
          homeTeamId: home, awayTeamId: away, seasonId: currentSeason.id, rawData: { id: matchId },
          score: { create: { homeTeamGoals: 1, awayTeamGoals: 0 } } } })
        const beforeCalls = remote.mock.calls.length
        const calls = await Promise.all([refreshPitchMatches('test-key', now), refreshPitchMatches('test-key', now)])
        expect(calls.reduce((sum, row) => sum + row.stored, 0)).toBe(1)
        expect(remote.mock.calls.slice(beforeCalls).filter(([url]) => url.pathname === '/v1/matches/m_smoke/live')).toHaveLength(1)
        expect(await (await providerEvents.GET(request, context)).json()).toMatchObject({ eventSource: 'pitch-api', events: [{ eventType: 'goal' }] })
        expect(await (await stats.GET(request, context)).json()).toMatchObject({ source: 'pitch-api', shots: { home: 4, away: 0 }, shotsOnTarget: { home: 2, away: 0 } })
        expect(await (await shots.GET(request, context)).json()).toMatchObject({ available: false })

        await prisma.match.update({ where: { id: matchId }, data: { status: 'FINISHED' } })
        const completed = await prisma.match.findUniqueOrThrow({ where: { id: matchId },
          include: { homeTeam: true, awayTeam: true, score: true, pitchRefresh: true } })
        expect(readPitchLive(completed, completed.pitchRefresh, +now + 4 * 60_000).events).toHaveLength(1)
        await refreshPitchMatches('test-key', new Date(+now + 1_000))
        expect(await (await providerEvents.GET(request, context)).json()).toMatchObject({ timelinePending: false, events: [{ eventType: 'goal' }] })
        expect(await (await shots.GET(request, context)).json()).toMatchObject({ available: false, pendingFinal: true })
        expect((await refreshPitchMatches('test-key', new Date(+now + 5_000))).requests).toBe(0)
        await refreshPitchMatches('test-key', new Date(+now + 120_000))
        expect(await (await shots.GET(request, context)).json()).toMatchObject({ available: true, source: 'pitch-api-shots',
          shots: [{ x: 90, y: 50, providerXg: 0.3 }] })
        expect((await refreshPitchMatches('test-key', new Date(+now + 240_000))).requests).toBe(0)
        expect(shotRequests).toBe(2)
      } finally {
        global.fetch = originalFetch
        await prisma.match.deleteMany({ where: { id: matchId } })
        await prisma.season.delete({ where: { id: currentSeason.id } })
      }
    })

    test('the shared request budget accepts only the allotted requests during concurrent reservations', async () => {
      const key = `smoke:${randomUUID()}`
      const results = await Promise.all(Array.from({ length: 10 }, () => reserveRequestBudget(key, 4, 60)))
      expect(results.filter(Boolean)).toHaveLength(4)
      expect(await reserveRequestBudget(`${key}:other`, 4, 60)).toBe(true)
    })

    test('verified account deletion is scoped to one account and removes authentication and owned records', async () => {
      const { removeVerifiedAccount } = require('@app/database/src/account-retention')
      const address = email('retention')
      const owner = await prisma.user.create({
        data: { email: address, normalizedEmail: address, emailVerified: new Date() },
      })
      const session = await prisma.session.create({
        data: { userId: owner.id, sessionToken: randomUUID(), expires: new Date(Date.now() + 60_000) },
      })
      await prisma.favorite.create({ data: { userId: owner.id, entityId: String(home), entityType: 'TEAM' } })
      const token = await prisma.authToken.create({
        data: { hash: randomUUID(), email: address, purpose: 'REGISTER', expiresAt: new Date(Date.now() + 60_000),
          emailJob: { create: { payload: 'local-fixture' } } },
      })

      expect(await removeVerifiedAccount(prisma, owner.id, false)).toBe('eligible')
      expect(await prisma.session.count({ where: { id: session.id } })).toBe(1)
      await expect(removeVerifiedAccount(runtime, owner.id, true)).rejects.toThrow()
      expect(await removeVerifiedAccount(prisma, owner.id, true)).toBe('deleted')
      expect(await removeVerifiedAccount(prisma, owner.id, true)).toBe('ineligible')
      expect(await Promise.all([
        prisma.session.count({ where: { userId: owner.id } }),
        prisma.favorite.count({ where: { userId: owner.id } }),
        prisma.starTransaction.count({ where: { userId: owner.id } }),
        prisma.authEmailJob.count({ where: { tokenHash: token.hash } }),
      ])).toEqual([0, 0, 0, 0])
      expect(await prisma.user.count({ where: { id: legacyId } })).toBe(1)
    })

    test('security alerts report login and registration spikes without identity or request data', async () => {
      const spy = jest.spyOn(console, 'warn').mockImplementation(() => {})
      const trusted = jest.replaceProperty(process, 'env', { ...process.env, VERCEL: '0', AUTH_TRUST_PROXY_IP: 'true' })
      const source = '192.0.2.123'
      try {
        const attempts = await Promise.all(Array.from({ length: 35 }, () =>
          reserveAccountAttempt('login', null, { 'x-real-ip': source })))
        expect(attempts.filter(Boolean)).toHaveLength(30)
        await Promise.all(Array.from({ length: 40 }, () => recordRegistrationVolume()))
        const events = spy.mock.calls.map(([record]) => JSON.parse(record))
        expect(events.map(({ event }) => event)).toEqual(['login_source_rate_threshold', 'registration_volume_threshold'])
        expect(events[0]).toMatchObject({ status: 429, scope: 'ip', requestId: expect.any(String) })
        expect(events[1]).toMatchObject({ count: 30, windowSeconds: 900, requestId: expect.any(String) })
        expect(JSON.stringify(events)).not.toContain(source)
      } finally {
        trusted.restore()
        spy.mockRestore()
      }
    })

    const dispatchSecret = 'test-only-push-dispatch-key-for-postgres-smoke'
    const vapidDetails = { subject: 'mailto:push@example.test', publicKey: 'test-public-key', privateKey: 'test-private-key' }
    function useTestDispatcher(keys = vapidDetails) {
      sendNotification.mockReset().mockResolvedValue({ statusCode: 201 })
      return jest.replaceProperty(process, 'env', {
        ...process.env, PUSH_DISPATCH_SECRET: dispatchSecret,
        VAPID_SUBJECT: keys.subject, VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey,
      })
    }
    function dispatch(secret = dispatchSecret) {
      return dispatcher.POST(new Request(app + '/api/internal/push', {
        method: 'POST', headers: { 'x-push-secret': secret },
      }))
    }
    async function pushDevice(label, expires, locale = 'en') {
      const user = await prisma.user.create({ data: { email: email(label) } })
      const session = await prisma.session.create({ data: { userId: user.id, sessionToken: randomUUID(), expires } })
      return prisma.pushSubscription.create({ data: {
        userId: user.id, sessionId: session.id, endpoint: `https://push.example.test/${label}`,
        p256dh: 'test-key', auth: 'test-auth', locale,
      } })
    }

    test('dispatcher sends goal and final alerts once to followers and retries temporary failures', async () => {
      const config = useTestDispatcher()
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const expires = new Date(Date.now() + 3600_000)
        const follower = await pushDevice('push-follower', expires, 'vi')
        await pushDevice('push-bystander', expires)
        await prisma.favorite.create({ data: { userId: follower.userId, entityType: 'TEAM', entityId: String(home) } })
        await prisma.match.create({ data: {
          id: pushFixtureId, utcDate: new Date(Date.now() - 60_000), status: 'IN_PLAY', leagueId,
          homeTeamId: home, awayTeamId: away,
        } })
        const score = { homeTeamGoals: 1, awayTeamGoals: 0, winner: 'HOME' }
        await prisma.matchScore.create({ data: { matchId: pushFixtureId, ...score } })
        await prisma.matchScore.update({ where: { matchId: pushFixtureId }, data: score })
        await prisma.match.update({ where: { id: pushFixtureId }, data: { status: 'FINISHED' } })
        await prisma.matchScore.update({ where: { matchId: pushFixtureId }, data: score })
        await prisma.matchScore.update({ where: { matchId: pushFixtureId }, data: score })
        const queued = await prisma.pushDelivery.findMany({ where: { matchId: pushFixtureId }, orderBy: { kind: 'desc' } })
        expect(queued.map(({ kind, subscriptionId }) => [kind, subscriptionId])).toEqual([
          ['GOAL', follower.id], ['FINAL', follower.id],
        ])
        const countByTitle = (title) => sendNotification.mock.calls.filter(([, payload]) => JSON.parse(payload).title === title).length
        sendNotification.mockImplementation(async (_subscription, payload) => {
          if (JSON.parse(payload).title === 'Bàn thắng' && countByTitle('Bàn thắng') === 1) {
            throw Object.assign(new Error('Temporary provider failure'), { statusCode: 503 })
          }
          return { statusCode: 201 }
        })
        expect((await dispatch('wrong-key')).status).toBe(401)
        expect(sendNotification).not.toHaveBeenCalled()
        const started = Date.now()
        const responses = await Promise.all([dispatch(), dispatch()])
        const results = await Promise.all(responses.map((response) => response.json()))
        expect(results.reduce((sum, { sent }) => sum + sent, 0)).toBe(1)
        expect(countByTitle('Bàn thắng')).toBe(1)
        expect(countByTitle('Kết quả chung cuộc')).toBe(1)
        expect(sendNotification).toHaveBeenCalledWith(
          { endpoint: follower.endpoint, keys: { p256dh: follower.p256dh, auth: follower.auth } },
          expect.stringContaining(`"subscriptionId":"${follower.id}"`),
          expect.objectContaining({ TTL: 300, timeout: 5000, vapidDetails }),
        )
        const goalKey = { subscriptionId: follower.id, eventKey: queued[0].eventKey }
        const goal = await prisma.pushDelivery.findUniqueOrThrow({ where: { subscriptionId_eventKey: goalKey } })
        expect(goal).toMatchObject({ sentAt: null, attempts: 1 })
        expect(goal.availableAt.getTime()).toBeGreaterThanOrEqual(started + 60_000)
        expect(goal.availableAt.getTime()).toBeLessThanOrEqual(Date.now() + 60_000)
        expect(await (await dispatch()).json()).toEqual({
          sent: 0, queue: { pending: 1, retrying: 1, expired: 0 },
        })
        await prisma.pushDelivery.update({
          where: { subscriptionId_eventKey: goalKey }, data: { availableAt: new Date(0) },
        })
        expect(await (await dispatch()).json()).toEqual({
          sent: 1, queue: { pending: 0, retrying: 0, expired: 0 },
        })
        expect(await (await dispatch()).json()).toEqual({
          sent: 0, queue: { pending: 0, retrying: 0, expired: 0 },
        })
        expect(countByTitle('Bàn thắng')).toBe(2)
        expect(countByTitle('Kết quả chung cuộc')).toBe(1)
        expect(await prisma.pushDelivery.findUniqueOrThrow({ where: { subscriptionId_eventKey: goalKey } }))
          .toMatchObject({ sentAt: expect.any(Date), attempts: 2 })
      } finally {
        warn.mockRestore()
        config.restore()
      }
    })

    test('dispatcher retries a real HTTPS push after the endpoint resets the connection', async () => {
      // Load web-push's ESM entry through Node, outside Jest's CommonJS mocks.
      const transport = process.getBuiltinModule('node:module').createRequire(transportPath)(transportPath)
      const scratch = await mkdtemp(join(tmpdir(), 'fa-push-https-'))
      const keyFile = join(scratch, 'key.pem')
      const certFile = join(scratch, 'cert.pem')
      const config = useTestDispatcher({ subject: vapidDetails.subject, ...transport.generateVAPIDKeys() })
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
      let server, agent, userId
      try {
        await promisify(execFile)('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
          '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1',
          '-keyout', keyFile, '-out', certFile], { timeout: 10_000 })
        const [key, cert] = await Promise.all([readFile(keyFile), readFile(certFile)])
        agent = new Agent({ ca: cert })
        let requests = 0
        let accepted
        server = createHttpsServer({ key, cert }, (request, response) => {
          if (++requests === 1) {
            request.socket.destroy()
            return
          }
          let bytes = 0
          request.on('data', (chunk) => { bytes += chunk.length })
          request.on('end', () => {
            accepted = { method: request.method, encoding: request.headers['content-encoding'], bytes }
            response.writeHead(201).end()
          })
        })
        await new Promise((done, fail) => {
          server.once('error', fail)
          server.listen(0, '127.0.0.1', done)
        })
        const endpoint = `https://127.0.0.1:${server.address().port}/test-push`
        const device = await pushDevice('push-https-retry', new Date(Date.now() + 3600_000))
        userId = device.userId
        const p256dh = createECDH('prime256v1').generateKeys().toString('base64url')
        await prisma.pushSubscription.update({ where: { id: device.id }, data: {
          endpoint, p256dh, auth: randomBytes(16).toString('base64url'),
        } })
        const deliveryKey = { subscriptionId: device.id, eventKey: 'local-https-reset' }
        const where = { subscriptionId_eventKey: deliveryKey }
        await prisma.pushDelivery.create({ data: { ...deliveryKey, matchId: fixtureId,
          kind: 'GOAL', homeTeam: 'Smoke Home', awayTeam: 'Smoke Away', homeScore: 1, awayScore: 0 } })
        let networkError
        sendNotification.mockImplementation(async (subscription, payload, options) => {
          expect(subscription.endpoint).toBe(endpoint)
          try {
            return await transport.sendNotification(subscription, payload, { ...options, agent })
          } catch (error) {
            networkError = error.code
            throw error
          }
        })

        const started = Date.now()
        expect(await (await dispatch()).json()).toMatchObject({ sent: 0, queue: { pending: 1, retrying: 1 } })
        expect(networkError).toBe('ECONNRESET')
        const failed = await prisma.pushDelivery.findUniqueOrThrow({ where })
        expect(failed).toMatchObject({ attempts: 1, sentAt: null })
        expect(failed.availableAt.getTime()).toBeGreaterThanOrEqual(started + 60_000)
        expect(failed.availableAt.getTime()).toBeLessThanOrEqual(Date.now() + 60_000)
        expect(await (await dispatch()).json()).toMatchObject({ sent: 0, queue: { retrying: 1 } })
        expect(requests).toBe(1)

        // Advance this fixture's retry deadline without slowing every smoke run by a minute.
        await prisma.pushDelivery.update({ where, data: { availableAt: new Date(0) } })
        expect(await (await dispatch()).json()).toMatchObject({ sent: 1, queue: { pending: 0, retrying: 0 } })
        expect(accepted).toMatchObject({ method: 'POST', encoding: 'aes128gcm' })
        expect(accepted.bytes).toBeGreaterThan(0)
        expect(await prisma.pushDelivery.findUniqueOrThrow({ where })).toMatchObject({ attempts: 2, sentAt: expect.any(Date) })
        expect(await (await dispatch()).json()).toMatchObject({ sent: 0 })
        expect(requests).toBe(2)
      } finally {
        agent?.destroy()
        if (server?.listening) await new Promise((done) => server.close(done))
        try {
          if (userId) await prisma.user.deleteMany({ where: { id: userId } })
        } finally {
          warn.mockRestore()
          config.restore()
          await rm(scratch, { recursive: true, force: true })
        }
      }
    }, 20_000)

    test('dispatcher drains a queue across batches and skips aged deliveries and expired sessions', async () => {
      const config = useTestDispatcher()
      try {
        const now = Date.now()
        const active = await pushDevice('push-backlog', new Date(now + 3600_000))
        const expired = await pushDevice('push-expired', new Date(now - 3600_000))
        const revoked = await pushDevice('push-provider-gone', new Date(now + 3600_000))
        const fixture = { matchId: fixtureId, kind: 'GOAL', homeTeam: 'Smoke Home', awayTeam: 'Smoke Away', homeScore: 1, awayScore: 0 }
        await prisma.pushDelivery.createMany({ data: [
          ...Array.from({ length: 103 }, (_, index) => ({
            ...fixture, subscriptionId: active.id, eventKey: `backlog-${index}`, createdAt: new Date(now - 60_000 + index),
          })),
          { ...fixture, subscriptionId: active.id, eventKey: 'aged-delivery', createdAt: new Date(now - 11 * 60_000) },
          { ...fixture, subscriptionId: expired.id, eventKey: 'expired-session' },
          { ...fixture, subscriptionId: revoked.id, eventKey: 'provider-gone' },
        ] })
        sendNotification.mockImplementation(async (subscription) => {
          if (subscription.endpoint === revoked.endpoint) throw Object.assign(new Error('Expired subscription'), { statusCode: 410 })
          return { statusCode: 201 }
        })
        expect(await (await dispatch()).json()).toEqual({
          sent: 100, queue: { pending: 4, retrying: 0, expired: 1 },
        })
        const sentTags = () => sendNotification.mock.calls.map(([, payload]) => JSON.parse(payload).tag)
        expect(sentTags()).toHaveLength(100)
        expect(sentTags()).not.toContain('backlog-100')
        expect(await (await dispatch()).json()).toEqual({
          sent: 3, queue: { pending: 0, retrying: 0, expired: 1 },
        })
        expect(await (await dispatch()).json()).toEqual({
          sent: 0, queue: { pending: 0, retrying: 0, expired: 1 },
        })
        expect(sentTags()).toHaveLength(104)
        expect(new Set(sentTags()).size).toBe(104)
        expect(sentTags()).not.toContain('aged-delivery')
        expect(sentTags()).not.toContain('expired-session')
        expect(await prisma.pushSubscription.count({ where: { id: { in: [expired.id, revoked.id] } } })).toBe(0)
        expect(await prisma.pushDelivery.findFirstOrThrow({
          where: { subscriptionId: active.id, eventKey: 'aged-delivery' },
        })).toMatchObject({ sentAt: null, attempts: 0 })
      } finally {
        config.restore()
      }
    })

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
      expect((await (await dashboard.GET()).json()).teams).toEqual([
        { id: away, name: 'Smoke Away', shortName: 'A', crest: null, standing: null },
      ])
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

    test('Premier League-only constraint and API prevent cross-league writes and reads', async () => {
      await expect(prisma.league.create({ data: { id: 2014, name: 'La Liga', country: 'Spain' } })).rejects.toThrow()
      expect(await prisma.league.count({ where: { name: { not: 'Premier League' } } })).toBe(0)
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
      const apply = (data) => importer.$queryRaw`SELECT public.apply_live_match_updates(${JSON.stringify([data])}::jsonb,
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
      const laterKickoff = '2026-12-28T12:00:00.000Z'
      await prisma.match.update({ where: { id: fixtureId }, data: { utcDate: new Date('2026-12-28T11:00:00.000Z') } })
      const providerSeason = { startDate, endDate }
      const competition = { id: leagueId, code: 'PL' }
      const homeTeam = { id: home, name: 'Smoke Home', shortName: 'H', coach: { id: null, name: null } }
      const awayTeam = { id: away, name: 'Smoke Away', shortName: 'A' }
      const fixture = {
        id: newFixtureId, status: 'TIMED', lastUpdated: '2026-12-01T12:00:00Z',
        utcDate: laterKickoff, homeTeam, awayTeam, season: providerSeason,
      }
      const standingsRow = {
        team: homeTeam, position: 1, playedGames: 2, won: 2, draw: 0, lost: 0,
        points: 6, goalsFor: 5, goalsAgainst: 0, goalDifference: 5,
      }
      const fixtures = [fixture, { ...fixture, id: fixtureId }]
      const paths = new Map([
        ['/competitions/PL', { ...competition, name: 'Premier League', currentSeason: providerSeason }],
        ['/competitions/PL/teams?season=2026', { competition, season: providerSeason, teams: [homeTeam, awayTeam] }],
        ['/competitions/PL/matches?season=2026', { competition, matches: fixtures }],
        ['/competitions/PL/standings?season=2026', { competition, season: providerSeason, standings: [{ type: 'TOTAL', table: [standingsRow] }] }],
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
          ['scripts/sync-current.ts', '--competition=PL', '--season=2026', '--require-standings'], {
            cwd, timeout: 15_000, env: { ...process.env, DATABASE_URL: roleUrl('football_ingest'), FOOTBALL_DATA_API_KEY: 'smoke-only',
              FOOTBALL_DATA_API_URL: `http://127.0.0.1:${provider.address().port}` },
          })
        expect(await prisma.match.findUnique({ where: { id: newFixtureId } })).toBeNull()
        await runImport()

        const response = await matches.GET(new NextRequest(`${app}/api/competitions/PL/matches?seasonId=${season.id}`), {
          params: Promise.resolve({ competition: 'PL' }),
        })
        expect(response.status).toBe(200)
        expect((await response.json()).matches).toEqual(expect.arrayContaining([
          expect.objectContaining({ id: newFixtureId, utcDate: laterKickoff }),
          expect.objectContaining({ id: fixtureId, utcDate: laterKickoff }),
        ]))

        fixtures[1] = { ...fixtures[1], homeTeam: awayTeam, awayTeam: homeTeam, lastUpdated: '2026-12-02T12:00:00Z' }
        await runImport()
        expect(await prisma.match.count({ where: { id: newFixtureId, leagueId, seasonId: season.id } })).toBe(1)
        expect(await prisma.match.findUnique({ where: { id: fixtureId } })).toMatchObject({
          status: 'TIMED', utcDate: new Date(laterKickoff), homeTeamId: home, awayTeamId: away,
        })
        expect(await prisma.standing.count({ where: { seasonId: season.id, teamId: home, points: 6 } })).toBe(1)
      } finally {
        await new Promise((done) => provider.close(done))
      }
    }, 35_000)

    test('the current team import refreshes player details and roster membership without rewriting club history', async () => {
      const { refreshCurrentTeamProfiles } = require('../../../packages/database/scripts/team-profile-sync')
      const oldClub = 1990501, newClub = 1990502
      const players = Array.from({ length: 22 }, (_, index) => ({
        id: 1990520 + index, name: `Roster Fixture ${index}`, position: 'Midfielder', shirtNumber: index + 1,
      }))
      const moved = players[11]
      await prisma.team.createMany({ data: [
        { id: oldClub, name: 'Old Club', shortName: 'Old' },
        { id: newClub, name: 'New Club', shortName: 'New' },
      ] })
      try {
        await prisma.player.create({ data: { id: moved.id, name: moved.name, position: 'FORWARD', shirtNumber: 99 } })
        await prisma.playerTeam.create({ data: { playerId: moved.id, teamId: oldClub, from: new Date('2025-07-01') } })
        const clubs = [
          { id: oldClub, name: 'Old Club', squad: players.slice(0, 11) },
          { id: newClub, name: 'New Club', address: 'Updated address',
            coach: { id: 777, name: 'New Coach', contract: { start: '2026-11-01' } }, squad: players.slice(11) },
        ]
        const fetchedAt = new Date('2026-12-19T10:00:00Z')
        await refreshCurrentTeamProfiles(prisma, clubs, fetchedAt)
        expect(await prisma.player.findUnique({ where: { id: moved.id } })).toMatchObject({
          position: 'MIDFIELDER', shirtNumber: moved.shirtNumber,
        })
        expect(await prisma.playerTeam.findMany({ where: { playerId: moved.id } })).toEqual(expect.arrayContaining([
          expect.objectContaining({ teamId: oldClub, rosterCurrent: false, from: new Date('2025-07-01'), to: null }),
          expect.objectContaining({ teamId: newClub, rosterCurrent: true, to: null }),
        ]))
        expect(await prisma.team.findUnique({ where: { id: newClub } })).toMatchObject({
          profileFetchedAt: fetchedAt, profileSnapshot: { address: 'Updated address', coach: clubs[1].coach },
        })

        await refreshCurrentTeamProfiles(prisma, [{ ...clubs[1], squad: [players[12]] }], new Date(+fetchedAt + 60_000))
        expect(await prisma.playerTeam.count({ where: { teamId: newClub, to: null, rosterCurrent: true } })).toBe(11)
        await refreshCurrentTeamProfiles(prisma, [{ ...clubs[0], squad: [...players.slice(0, 11), moved] }], new Date(+fetchedAt - 60_000))
        expect(await prisma.playerTeam.count({ where: { teamId: oldClub, playerId: moved.id, rosterCurrent: true } })).toBe(0)
      } finally {
        await prisma.player.deleteMany({ where: { id: { in: players.map(({ id }) => id) } } })
        await prisma.team.deleteMany({ where: { id: { in: [oldClub, newClub] } } })
      }
    })

    test('Compare supports shared data and reports when common data is missing', async () => {
      const request = new NextRequest(`${app}/api/persons/compare?p1=${firstPlayer}&p2=${secondPlayer}`)
      let response = await compare.GET(request)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ metricsAvailable: false, verdict: null })
      await prisma.playerSeasonSnapshot.createMany({ data: [
        { playerId: firstPlayer, teamId: home, seasonId: season.id, metrics: { shotsPer90: 1.5 } },
        { playerId: secondPlayer, teamId: away, seasonId: season.id, metrics: { shotsPer90: 0.5 } },
      ] })
      response = await compare.GET(request)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ metricsAvailable: true, statsSeason: season.year })
    })

    test('Scouting attributes a transferred player to each club using that club’s current-season data', async () => {
      const transfer = new Date('2026-10-01')
      await prisma.season.update({ where: { id: season.id }, data: { isCurrent: true } })
      oldSeason = await prisma.season.create({ data: {
        leagueId, year: 2025, startDate: new Date('2025-07-01'), endDate: new Date('2026-06-01'),
      } })
      await prisma.player.createMany({ data: [
        { id: ambiguousPlayer, name: 'Smoke Player Three', position: 'FORWARD' },
        { id: optaPlayer, name: 'Smoke Player Opta', position: 'FORWARD' },
      ] })
      await prisma.playerTeam.updateMany({ where: { playerId: firstPlayer, teamId: home }, data: { to: transfer } })
      await prisma.playerTeam.createMany({ data: [
        { playerId: firstPlayer, teamId: away, from: transfer },
        { playerId: secondPlayer, teamId: home, to: new Date('2026-06-01') },
        { playerId: ambiguousPlayer, teamId: home, to: transfer },
        { playerId: ambiguousPlayer, teamId: away, from: transfer },
      ] })
      await prisma.playerStats.createMany({ data: [
        { playerId: secondPlayer, seasonId: season.id, dataSource: 'REAL', matchesPlayed: 3, goals: 1 },
        { playerId: ambiguousPlayer, seasonId: season.id, dataSource: 'REAL', matchesPlayed: 9, goals: 99 },
      ] })
      await prisma.playerSeasonSnapshot.createMany({ data: [
        { playerId: firstPlayer, teamId: away, seasonId: season.id, metrics: { matchesPlayed: 4, goals: 3, assists: 0 } },
        { playerId: secondPlayer, teamId: home, seasonId: oldSeason.id, metrics: { matchesPlayed: 6, goals: 20 } },
      ] })
      await prisma.playerOptaSeason.create({ data: {
        playerId: optaPlayer, teamId: home, seasonId: season.id, exportedAt: transfer,
        matchesPlayed: 4, minutesPlayed: 330, metrics: { goals: 0, assists: 2 },
      } })
      const score = { homeTeamGoals: 2, awayTeamGoals: 0 }
      await prisma.match.update({
        where: { id: fixtureId }, data: {
          status: 'FINISHED', utcDate: new Date('2026-09-20'),
          score: { upsert: { update: score, create: score } },
        },
      })
      await prisma.match.create({ data: {
        id: oldFixtureId, utcDate: new Date('2026-05-20'), status: 'FINISHED', leagueId,
        seasonId: oldSeason.id, homeTeamId: home, awayTeamId: away, score: { create: score },
      } })
      await prisma.playerMatchStat.createMany({ data: [
        { playerId: firstPlayer, teamId: home, matchId: fixtureId, source: 'HIGHLIGHTLY', minutes: 90, goals: 2 },
        { playerId: firstPlayer, teamId: home, matchId: fixtureId, source: 'API_FOOTBALL', minutes: 90, goals: 2 },
        { playerId: firstPlayer, teamId: home, matchId: oldFixtureId, source: 'HIGHLIGHTLY', minutes: 90, goals: 12 },
      ] })

      const report = async (teamId) => {
        const response = await scouting.GET(new Request(app), { params: Promise.resolve({ teamId: String(teamId) }) })
        expect(response.status).toBe(200)
        return response.json()
      }
      const [homeReport, awayReport] = await Promise.all([report(home), report(away)])
      expect(homeReport.playerStatsSeason).toBe(2026)
      expect(homeReport.playerStatsSource).toBe('multiple')
      expect(homeReport.recentForm.map(({ id }) => id)).toEqual([fixtureId])
      expect(homeReport.keyPlayers).toEqual([
        expect.objectContaining({ id: firstPlayer, matchesPlayed: 1, goals: 2, assists: null, source: 'highlightly', coverage: 'matches' }),
        expect.objectContaining({ id: optaPlayer, matchesPlayed: 4, goals: 0, assists: 2, source: 'opta' }),
      ])
      expect(awayReport.playerStatsSeason).toBe(2026)
      expect(awayReport.keyPlayers).toEqual([
        expect.objectContaining({ id: firstPlayer, matchesPlayed: 4, goals: 3, assists: 0, source: 'api-football', coverage: 'season' }),
        expect.objectContaining({ id: secondPlayer, matchesPlayed: 3, goals: 1, source: 'database' }),
      ])

      const [beforeTransfer, afterTransfer] = scoutingFixtureIds
      await prisma.match.createMany({ data: [
        { id: beforeTransfer, utcDate: new Date('2026-09-27'), status: 'FINISHED', leagueId, seasonId: season.id, homeTeamId: home, awayTeamId: away },
        { id: afterTransfer, utcDate: new Date('2026-10-17'), status: 'FINISHED', leagueId, seasonId: season.id, homeTeamId: away, awayTeamId: home },
      ] })
      const homeScope = { playerId: firstPlayer, teamId: home, seasonId: season.id }
      const homeSnapshot = { matchesPlayed: 1, goals: 2, assists: 0 }
      await prisma.playerSeasonSnapshot.upsert({
        where: { playerId_teamId_seasonId: homeScope },
        create: { ...homeScope, metrics: homeSnapshot }, update: { metrics: homeSnapshot },
      })
      await prisma.playerMatchStat.create({ data: {
        playerId: firstPlayer, teamId: away, matchId: afterTransfer, source: 'HIGHLIGHTLY', minutes: 90, goals: 0,
      } })
      await prisma.soccerDataPlayerMatchStat.createMany({ data: [
        { playerId: firstPlayer, teamId: home, matchId: fixtureId, minutes: 90, goals: 2, assists: 0 },
        { playerId: firstPlayer, teamId: home, matchId: beforeTransfer, minutes: 70, goals: 1, assists: 1 },
        { playerId: firstPlayer, teamId: away, matchId: afterTransfer, minutes: 90, goals: 0, assists: null },
        { playerId: firstPlayer, teamId: home, matchId: oldFixtureId, minutes: 90, goals: 12, assists: 5 },
      ] })
      expect((await report(away)).keyPlayers.find(({ id }) => id === firstPlayer)).toMatchObject({
        matchesPlayed: 4, source: 'api-football',
      })
      await prisma.playerSeasonSnapshot.update({
        where: { playerId_teamId_seasonId: { playerId: firstPlayer, teamId: away, seasonId: season.id } },
        data: { metrics: { matchesPlayed: 1, goals: 0 } },
      })
      const [homeWithSoccerData, awayWithSoccerData] = await Promise.all([report(home), report(away)])
      expect(homeWithSoccerData.keyPlayers.find(({ id }) => id === firstPlayer)).toMatchObject({
        matchesPlayed: 2, goals: 3, assists: 1, source: 'soccer-data', coverage: 'matches',
      })
      expect(awayWithSoccerData.keyPlayers.find(({ id }) => id === firstPlayer)).toMatchObject({
        matchesPlayed: 1, goals: 0, assists: null, source: 'soccer-data', coverage: 'matches',
      })
      await prisma.season.update({ where: { id: season.id }, data: { isCurrent: false } })
      expect(await report(home)).toMatchObject({ keyPlayers: [], recentForm: [], playerStatsSeason: null, playerStatsSource: null })
    })
  })
}
