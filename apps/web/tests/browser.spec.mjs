import { expect, test } from '@playwright/test'

test('login rejects blank and malformed input and can toggle password visibility', async ({ page }) => {
  await page.goto('/login')
  const login = page.getByRole('main')
  const email = login.getByLabel('Email', { exact: true })
  const password = login.getByLabel('Password', { exact: true })
  const submit = login.getByRole('button', { name: 'Sign In', exact: true })

  await submit.click()
  await expect(email).toBeFocused()
  expect(await email.evaluate((input) => input.validity.valueMissing)).toBe(true)

  await email.fill('not-an-email')
  await password.fill('test-only-password')
  await submit.click()
  expect(await email.evaluate((input) => input.validity.typeMismatch)).toBe(true)
  await expect(page).toHaveURL(/\/login$/)

  await login.getByRole('button', { name: 'Show password' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await login.getByRole('button', { name: 'Hide password' }).click()
  await expect(password).toHaveAttribute('type', 'password')
})

test('global search renders a result and returns focus after Escape', async ({ page }) => {
  await page.route('**/api/search?*', async (route) => {
    await route.fulfill({ json: { players: [], teams: [{ id: 57, name: 'Arsenal' }], matches: [] } })
  })
  await page.goto('/login')
  const trigger = page.getByRole('button', { name: 'Search football data' })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'Search football data' })
  const input = dialog.getByRole('searchbox')
  await expect(input).toBeFocused()
  await input.fill('Arsenal')
  await expect(dialog.getByRole('link', { name: 'Arsenal' })).toHaveAttribute('href', '/teams/57')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('Vietnamese login is readable without horizontal page overflow', async ({ context, page, baseURL }) => {
  await context.addCookies([{ name: 'FA_LOCALE', value: 'vi', url: baseURL }])
  await page.goto('/login')
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi')
  await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible()
  await expect(page.getByRole('main').getByLabel('Mật khẩu', { exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
})

test('guest dashboard offers sign-in and private endpoints enforce access', async ({ page, request }) => {
  await page.goto('/dashboard')
  const signIn = page.getByRole('main').getByRole('link', { name: 'Sign in' })
  await expect(signIn).toHaveAttribute('href', '/login?callbackUrl=%2Fdashboard')

  const [dashboard, admin] = await Promise.all([
    request.get('/api/dashboard'),
    request.get('/api/admin'),
  ])
  expect(dashboard.status()).toBe(401)
  expect(admin.status()).toBe(404)
})

test('Live separates recent results and shows the live badge only while a match is active', async ({ page }) => {
  test.setTimeout(60_000)
  const result = {
    id: 101,
    utcDate: new Date(Date.now() - 3 * 60 * 60_000).toISOString(),
    status: 'FINISHED',
    homeTeam: { id: 1, name: 'Everton' },
    awayTeam: { id: 2, name: 'Manchester City' },
    score: { fullTime: { home: 0, away: 0 } },
  }
  const fixture = {
    id: 102,
    utcDate: new Date(Date.now() - 25 * 60_000).toISOString(),
    status: 'IN_PLAY',
    minute: 25,
    homeTeam: { id: 3, name: 'Arsenal' },
    awayTeam: { id: 4, name: 'Liverpool' },
    score: { fullTime: { home: 1, away: 0 } },
  }
  let matches = [result]
  await page.route(
    (url) => url.pathname === '/api/matches' && url.searchParams.get('recentResults') === 'true',
    (route) => route.fulfill({ json: { matches, providerCheckedAt: new Date().toISOString() } }),
  )

  await page.goto('/live')
  const main = page.getByRole('main')
  const status = main.getByRole('heading', { name: 'No matches are live right now' })
  const badge = main.getByText(/^live$/i)
  const recent = main.getByRole('region', { name: 'Recent results' })
  await expect(status).toBeVisible()
  await expect(badge).toHaveCount(0)
  await expect(recent.getByRole('link', { name: 'Everton vs Manchester City' }).getByText('FT')).toBeVisible()

  matches = [result, fixture]
  await expect(badge).toBeVisible({ timeout: 12_000 })
  await expect(status).toHaveCount(0)
  await expect(main.getByRole('link', { name: 'Arsenal vs Liverpool' })).toBeVisible()
  await expect(recent.getByRole('link', { name: 'Arsenal vs Liverpool' })).toHaveCount(0)

  matches = [result, { ...fixture, status: 'FINISHED' }]
  await expect(status).toBeVisible({ timeout: 12_000 })
  await expect(badge).toHaveCount(0)
  await expect(recent.getByRole('link', { name: 'Arsenal vs Liverpool' }).getByText('FT')).toBeVisible()
})

test('team fixture and result card titles are inset from the borders', async ({ page, isMobile }) => {
  const club = { id: 91_001, name: 'Riverside Athletic', shortName: 'Riverside' }
  const opponent = { id: 91_002, name: 'Longborough United Football Club' }
  const match = { homeTeam: club, awayTeam: opponent, competition: { id: 2021, name: 'Premier League' } }
  await page.route('**/api/teams/91001', (route) => route.fulfill({ json: club }))
  await page.route('**/api/teams/91001/matches?*', (route) => route.fulfill({
    json: {
      matches: [
        { ...match, id: 91_003, utcDate: new Date(Date.now() - 86_400_000).toISOString(), status: 'FINISHED',
          score: { winner: 'HOME_TEAM', fullTime: { home: 2, away: 1 } } },
        { ...match, id: 91_004, utcDate: new Date(Date.now() + 86_400_000).toISOString(), status: 'TIMED' },
      ],
      nextOffset: null,
    },
  }))
  await page.setViewportSize(isMobile ? { width: 320, height: 780 } : { width: 1440, height: 900 })
  await page.goto('/teams/91001')
  const history = page.getByRole('region', { name: 'Fixtures & results' })
  await expect(history).toBeVisible()

  for (const name of ['Results', 'Upcoming fixtures']) {
    if (isMobile) await history.getByRole('button', { name, exact: true }).click()
    const card = history.getByRole('region', { name, exact: true })
    const heading = card.getByRole('heading', { name, exact: true })
    await expect(heading).toBeVisible()
    await expect(heading).toHaveCSS('clip-path', 'none')
    const spacing = await heading.evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const text = range.getBoundingClientRect()
      const border = element.closest('section').getBoundingClientRect()
      return { left: text.left - border.left, right: border.right - text.right, top: text.top - border.top }
    })
    expect(spacing.left, name).toBeGreaterThanOrEqual(16)
    expect(spacing.right, name).toBeGreaterThanOrEqual(16)
    expect(spacing.top, name).toBeGreaterThanOrEqual(12)
    await expect(card.getByRole('link', { name: /Longborough United Football Club/ })).toBeVisible()
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth))
})
