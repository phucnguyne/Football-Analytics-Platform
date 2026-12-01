import { spawnSync } from 'node:child_process'

if (process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production') {
  if (process.env.VERCEL_GIT_COMMIT_REF !== 'main') {
    throw new Error('Deploy production through the Vercel Git integration on main.')
  }

  let url
  try {
    url = new URL(process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL)
  } catch {
    throw new Error('Configure a PostgreSQL DATABASE_URL in the Vercel Production environment.')
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.pathname.length <= 1) {
    throw new Error('Configure a valid PostgreSQL database URL for Vercel migrations.')
  }

  // Supabase's shared pooler uses the same credentials for transaction and session mode.
  if (url.hostname.endsWith('.pooler.supabase.com') && url.port === '6543') {
    url.port = '5432'
    url.searchParams.delete('pgbouncer')
  }
  if (url.searchParams.get('pgbouncer') === 'true' || url.port === '6543') {
    throw new Error('Set MIGRATION_DATABASE_URL to a direct or session-mode database URL.')
  }

  const result = spawnSync('pnpm', ['db:migrate:deploy'], {
    env: { ...process.env, DATABASE_URL: url.href },
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
