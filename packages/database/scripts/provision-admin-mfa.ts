import { createPrismaClient } from '../src/create-client'
import { authenticator } from 'otplib'
import { encryptAdminSecret } from '../src/admin-totp'

async function provision() {
  const [email, option] = process.argv.slice(2)
  if (!process.stdout.isTTY || !email || (option && option !== '--replace')) {
    throw new Error('Use a private terminal: tsx scripts/provision-admin-mfa.ts <email> [--replace]')
  }
  const db = createPrismaClient()
  try {
    const secret = authenticator.generateSecret(20)
    const uri = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'admin:accounts'}, 0))`
      const admin = await tx.user.findFirst({ where: { normalizedEmail: email.trim().toLowerCase(), role: 'ADMIN', emailVerified: { not: null } },
        select: { id: true, email: true, adminMfa: { select: { userId: true } } } })
      if (!admin) throw new Error('Verified admin account not found')
      if (admin.adminMfa && option !== '--replace') throw new Error('Authenticator already configured; use --replace only for recovery')
      const record = { encryptedSecret: encryptAdminSecret(admin.id, secret), lastAcceptedStep: -1 }
      await tx.adminMfa.upsert({ where: { userId: admin.id }, create: { userId: admin.id, ...record }, update: record })
      await tx.session.deleteMany({ where: { userId: admin.id } })
      return authenticator.keyuri(admin.email, 'Football Analytics Platform', secret)
    })
    process.stdout.write(`Add this private setup key to your authenticator app and then sign in again.\n${secret}\n${uri}\n`)
  } finally {
    await db.$disconnect()
  }
}

void provision().catch(error => {
  console.error(error instanceof Error && !(error.name.startsWith('Prisma')) ? error.message : 'Could not provision authenticator')
  process.exitCode = 1
})
