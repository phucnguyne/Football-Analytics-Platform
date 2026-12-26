import 'server-only'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { env } from '@/lib/env'
import { recordRegistrationVolume, reserveAccountAttempt } from '@/lib/login-rate-limit'
import { logServerError } from '@/lib/server-logger'
import { readSmallJson, RequestBodyTooLarge } from '@/lib/read-small-json'
import { accountEmail } from './identity'
import { accountLinksEnabled } from './config'
import { findAccountCode, findAccountToken, redeemAccountVerification, requestAccountVerification } from './lifecycle'

const requestSchema = z.object({
  email: accountEmail,
  locale: z.enum(['vi', 'en']).default('en'),
  callbackUrl: z.string().max(1024).optional(),
  legacy: z.boolean().optional(),
})
const password = z.string().min(1).max(256)
const redeemSchema = z.union([z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  password,
  legacy: z.boolean().optional(),
}), z.object({ email: accountEmail, code: z.string().regex(/^[0-9]{6}$/), password })])

function json(data: object, status: number) {
  return NextResponse.json(data, {
    status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
  })
}

export function accountPost(action: 'register' | 'forgot-password' | 'verify-email' | 'reset-password') {
  return async (request: Request) => {
    if (request.headers.get('origin') !== new URL(env.NEXTAUTH_URL).origin ||
        request.headers.get('sec-fetch-site') === 'cross-site') {
      return json({ error: 'forbidden' }, 403)
    }

    try {
      const rawBody = await readSmallJson(request, 4096).catch(error => {
        if (error instanceof SyntaxError) return null
        throw error
      })
      const body = rawBody && typeof rawBody === 'object' ? rawBody : null
      const headers = Object.fromEntries(request.headers)
      if (action === 'register' || action === 'forgot-password') {
        const parsed = requestSchema.safeParse(body)
        if (!parsed.success) return json({ error: 'invalidEmail' }, 400)
        const { email, locale, callbackUrl, legacy } = parsed.data
        const purpose = action === 'forgot-password' ? 'RESET' : legacy ? 'LEGACY_VERIFY' : 'REGISTER'
        if (!accountLinksEnabled(purpose)) return json({ error: 'unavailable' }, 503)
        if (await reserveAccountAttempt(`ask:${purpose}`, email, headers)) {
          await requestAccountVerification(purpose, email, locale, callbackUrl)
        }
        return json({ accepted: true }, 202)
      }

      const parsed = redeemSchema.safeParse(body)
      if (!parsed.success) return json({ error: body && 'token' in body && body.token ? 'invalidLink' : 'invalidCode' }, 400)
      const data = parsed.data
      const isLink = 'token' in data
      const purpose = action === 'reset-password' ? 'RESET' : isLink && data.legacy ? 'LEGACY_VERIFY' : 'REGISTER'
      if (!accountLinksEnabled(purpose)) return json({ error: 'unavailable' }, 503)
      const link = isLink ? await findAccountToken(data.token, purpose) : null
      const email = isLink ? link?.email ?? null : data.email
      if (!await reserveAccountAttempt(`redeem:${purpose}`, email, headers)) {
        return json({ error: 'rateLimited' }, 429)
      }
      const entry = isLink ? link : await findAccountCode(data.email, data.code, purpose === 'RESET' ? 'RESET' : 'REGISTER')
      if (!entry) return json({ error: isLink ? 'invalidLink' : 'invalidCode' }, 400)
      const result = await redeemAccountVerification(entry, data.password)
      if ('error' in result) return json({ error: result.error }, 400)
      if (purpose === 'REGISTER') {
        await recordRegistrationVolume().catch(() => logServerError('registration_metrics_failed', { status: 503 }))
      }
      return json(action === 'reset-password' ? { success: true } : result, 200)
    } catch (error) {
      if (error instanceof RequestBodyTooLarge) return json({ error: 'requestTooLarge' }, 413)
      logServerError('account_request_failed', { action, status: 503 })
      return json({ error: 'unavailable' }, 503)
    }
  }
}
