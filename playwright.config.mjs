import { defineConfig, devices } from '@playwright/test'

const port = 38417
const baseURL = `http://127.0.0.1:${port}`
const testDatabaseUrl = process.env.PLAYWRIGHT_DATABASE_URL

if (testDatabaseUrl) {
  const database = new URL(testDatabaseUrl)
  if (!['postgresql:', 'postgres:'].includes(database.protocol) ||
      !['127.0.0.1', 'localhost'].includes(database.hostname) ||
      !/^\/ci(?:_[a-z]+)?$/.test(database.pathname)) {
    throw new Error('PLAYWRIGHT_DATABASE_URL must point to a localhost PostgreSQL database named ci or ci_<suffix>')
  }
}

export default defineConfig({
  testDir: './apps/web/tests',
  testMatch: '**/*.spec.mjs',
  forbidOnly: Boolean(process.env.CI),
  workers: 2,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'chromium-mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `pnpm --filter @app/config build && pnpm --filter @app/web exec next dev --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/api/health`,
    timeout: 120_000,
    env: {
      DATABASE_URL: testDatabaseUrl || 'postgresql://playwright:playwright@127.0.0.1:1/playwright?connect_timeout=2',
      NEXTAUTH_SECRET: 'playwright-local-only-placeholder-secret',
      NEXTAUTH_URL: baseURL,
      NEXT_PUBLIC_APP_URL: baseURL,
      NEXT_TELEMETRY_DISABLED: '1',
      FOOTBALL_DATA_API_KEY: 'playwright-local-only',
      FOOTBALL_DATA_API_URL: 'http://127.0.0.1:1',
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_playwright_placeholder',
      AUTH_PUBLIC_REGISTRATION: 'false',
      AUTH_REQUIRE_VERIFIED: 'true',
      AUTH_ARGON2_WRITES: 'false',
    },
  },
})
