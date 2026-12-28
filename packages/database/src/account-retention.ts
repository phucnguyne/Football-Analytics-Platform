import type { PrismaClient } from '@prisma/client'

export function removeVerifiedAccount(db: PrismaClient, userId: string, apply: boolean) {
  return db.$transaction(async (tx) => {
    const candidate = await tx.user.findUnique({
      where: { id: userId }, select: { normalizedEmail: true },
    })
    const email = candidate?.normalizedEmail
    if (!email) return 'ineligible' as const

    // Share the identity lock with verification and password recovery.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('identity:' || ${email}, 0))`
    const [account] = await tx.$queryRaw<{ eligible: boolean }[]>`
      SELECT role = 'USER' AND "emailVerified" IS NOT NULL AND "normalizedEmail" = ${email}
        AND public.normalize_account_email("email") = ${email} AS eligible
      FROM public.users WHERE id = ${userId} FOR UPDATE
    `
    if (!account?.eligible) return 'ineligible' as const
    const [identity] = await tx.$queryRaw<{ unique: boolean }[]>`
      SELECT COUNT(*) = 1 AS "unique" FROM public.users WHERE public.normalize_account_email("email") = ${email}
    `
    if (!identity.unique) return 'ineligible' as const
    if (!apply) return 'eligible' as const

    // Account-owned data is removed by foreign keys. Pending registration codes may lack a user ID.
    await tx.authToken.deleteMany({ where: { userId: null, email } })
    await tx.user.delete({ where: { id: userId } })
    return 'deleted' as const
  })
}
