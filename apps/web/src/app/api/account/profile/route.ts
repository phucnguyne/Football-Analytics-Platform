import { NextResponse } from 'next/server'
import { z } from 'zod'
import prisma from '@app/database/src/client'
import { getUserId } from '@/lib/auth'
import { env } from '@/lib/env'
import { profileEditIntervalMs, profileNameMaxLength, toAccountProfile } from '@/lib/account/profile'

const nameSchema = z.object({
  displayName: z.string().trim().min(1).max(profileNameMaxLength).regex(/^[^\p{Cc}]+$/u),
}).strict()

function json(body: object, status: number) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function PATCH(request: Request) {
  if (request.headers.get('origin') !== new URL(env.NEXTAUTH_URL).origin ||
      request.headers.get('sec-fetch-site') === 'cross-site') {
    return json({ error: 'forbidden' }, 403)
  }
  const userId = await getUserId()
  if (!userId) return json({ error: 'unauthorized' }, 401)

  const parsed = nameSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return json({ error: 'invalidDisplayName' }, 400)
  const { displayName } = parsed.data

  const result = await prisma.$transaction(async (tx) => {
    const [user] = await tx.$queryRaw<{
      displayName: string | null; username: string | null; profileUpdatedAt: Date | null
    }[]>`
      SELECT "displayName", username, "profileUpdatedAt"
      FROM users WHERE id = ${userId} FOR UPDATE
    `
    if (!user) return { status: 401, body: { error: 'unauthorized' } }

    const profile = toAccountProfile(user)
    if (profile.displayName === displayName) return { status: 200, body: { profile } }

    // With the account row locked, both the cooldown check and name write see the latest edit.
    const now = new Date()
    if (user.profileUpdatedAt && now.getTime() - user.profileUpdatedAt.getTime() < profileEditIntervalMs) {
      return { status: 429, body: { error: 'profileEditCooldown', profile } }
    }

    await tx.user.update({ where: { id: userId }, data: { displayName, profileUpdatedAt: now } })
    return { status: 200, body: { profile: toAccountProfile({ ...user, displayName, profileUpdatedAt: now }) } }
  })
  return json(result.body, result.status)
}
