import { randomInt, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { expect, test } from '@playwright/test'

const fromDatabase = createRequire(new URL('../../../packages/database/package.json', import.meta.url))
const fromWeb = createRequire(new URL('../package.json', import.meta.url))

test('a signed-in user follows a club, sees it after reload, and signs out', async ({ page }) => {
  const databaseUrl = process.env.PLAYWRIGHT_DATABASE_URL
  test.skip(!databaseUrl, 'Set PLAYWRIGHT_DATABASE_URL to run the PostgreSQL-backed browser flow')
  test.setTimeout(240_000)

  const { createPrismaClient } = fromDatabase('./src/create-client.ts')
  const { hash } = fromWeb('bcryptjs')
  const prisma = createPrismaClient(databaseUrl)
  const runId = randomUUID()
  const email = `e2e-${runId}@example.test`
  const password = randomUUID()
  const teamId = randomInt(1_000_000_000, 2_000_000_000)
  const teamName = `Riverside Athletic ${runId.slice(0, 8)}`
  const teamPath = `/teams/${teamId}`
  let fixture

  try {
    const passwordHash = await hash(password, 10)
    fixture = await prisma.$transaction(async (tx) => {
      await tx.league.createMany({ data: { id: 2021, name: 'Premier League', country: 'England' }, skipDuplicates: true })
      const league = await tx.league.findUniqueOrThrow({ where: { name: 'Premier League' } })
      const season = await tx.season.create({ data: {
        leagueId: league.id,
        year: randomInt(10_000, 1_000_000),
        startDate: new Date('2025-08-01T00:00:00Z'),
        endDate: new Date('2026-06-01T00:00:00Z'),
      } })
      await tx.team.create({ data: { id: teamId, name: teamName, shortName: 'Riverside', seasons: { create: { seasonId: season.id } } } })
      const user = await tx.user.create({ data: { email, normalizedEmail: email, password: passwordHash, emailVerified: new Date() } })
      return { userId: user.id, seasonId: season.id }
    })

    await page.goto(teamPath)
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { name: teamName })).toBeVisible({ timeout: 20_000 })
    await main.getByRole('link', { name: 'Follow team' }).click()
    await expect(page).toHaveURL(`/login?callbackUrl=${encodeURIComponent(teamPath)}`)
    await main.getByLabel('Email', { exact: true }).fill(email)
    await main.getByLabel('Password', { exact: true }).fill(password)
    await main.getByRole('button', { name: 'Sign In', exact: true }).click()
    await expect(page).toHaveURL(teamPath, { timeout: 35_000 })

    await main.getByRole('button', { name: 'Follow team' }).click()
    await expect(main.getByRole('button', { name: 'Unfollow team' })).toHaveAttribute('aria-pressed', 'true')
    const favorite = await prisma.favorite.findFirst({ where: { userId: fixture.userId, entityType: 'TEAM', entityId: String(teamId) } })
    expect(favorite).not.toBeNull()

    await page.goto('/dashboard')
    const club = page.locator('#favorite-teams').getByRole('link', { name: teamName })
    await expect(club).toHaveAttribute('href', teamPath, { timeout: 40_000 })
    await page.reload()
    await expect(club).toBeVisible()

    await main.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(main.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible()
    expect((await page.request.get('/api/dashboard')).status()).toBe(401)
    expect(await prisma.session.count({ where: { userId: fixture.userId } })).toBe(0)
  } finally {
    try {
      if (fixture) await prisma.$transaction([
        prisma.user.delete({ where: { id: fixture.userId } }),
        prisma.team.delete({ where: { id: teamId } }),
        prisma.season.delete({ where: { id: fixture.seasonId } }),
      ])
    } finally {
      await prisma.$disconnect()
    }
  }
})
