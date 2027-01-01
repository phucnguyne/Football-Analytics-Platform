import { createPrismaClient } from '../src/create-client'
import { removeVerifiedAccount } from '../src/account-retention'

async function main() {
  const [userId, mode, ...extra] = process.argv.slice(2)
  if (!process.env.DATABASE_URL || !userId || !/^[A-Za-z0-9_-]{1,128}$/.test(userId) ||
      (mode !== undefined && mode !== '--apply') || extra.length) {
    console.error('Set DATABASE_URL explicitly, then run tsx scripts/remove-verified-account.ts <user-id> [--apply].')
    process.exitCode = 1
    return
  }

  const db = createPrismaClient()
  try {
    const result = await removeVerifiedAccount(db, userId, mode === '--apply')
    console.log(result)
    if (result === 'ineligible') process.exitCode = 1
  } finally {
    await db.$disconnect()
  }
}

void main().catch(() => {
  console.error('Account deletion did not complete.')
  process.exitCode = 1
})
