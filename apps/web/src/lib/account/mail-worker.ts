import 'server-only'
import { constants, createDecipheriv, privateDecrypt } from 'node:crypto'
import prisma from '@app/database/src/client'
import type { AccountMail } from './mail-payload'

function openMail(payload: string, privateKey: string): AccountMail {
  const [wrapped, iv, tag, ciphertext] = payload.split('.').map((part) => Buffer.from(part, 'base64url'))
  const key = privateDecrypt({
    key: privateKey.replace(/\\n/g, '\n'), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256',
  }, wrapped)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'))
}

export async function sendAccountEmails() {
  const from = process.env.AUTH_MAIL_FROM
  const key = process.env.AUTH_MAIL_PRIVATE_KEY
  const apiKey = process.env.RESEND_API_KEY
  if (!from || !key || !apiKey) throw new Error('Auth email worker not configured')

  // An expired token deletes its payload through the foreign key.
  await prisma.authToken.deleteMany({ where: { expiresAt: { lte: new Date() } } })
  const jobs = await prisma.$queryRaw<{ tokenHash: string; attempts: number; availableAt: Date }[]>`
    WITH pending AS (
      SELECT j."tokenHash" FROM public.auth_email_jobs j
      JOIN public.auth_tokens t ON t.hash = j."tokenHash"
      WHERE j."availableAt" <= CURRENT_TIMESTAMP AND t."consumedAt" IS NULL
        AND t."expiresAt" > CURRENT_TIMESTAMP
      ORDER BY j."availableAt" LIMIT 20 FOR UPDATE OF j SKIP LOCKED
    )
    UPDATE public.auth_email_jobs j
    SET "availableAt" = CURRENT_TIMESTAMP + INTERVAL '2 minutes', attempts = j.attempts + 1
    FROM pending WHERE j."tokenHash" = pending."tokenHash"
    RETURNING j."tokenHash", j.attempts, j."availableAt"
  `
  const outcomes = []
  for (let start = 0; start < jobs.length; start += 4) {
    outcomes.push(...await Promise.all(jobs.slice(start, start + 4).map(async (job) => {
      const where = { tokenHash: job.tokenHash, availableAt: job.availableAt }
      const current = await prisma.authEmailJob.findFirst({
        where: { ...where, token: { consumedAt: null, expiresAt: { gt: new Date() } } },
        select: { payload: true, token: { select: { createdAt: true } } },
      })
      if (!current) return 'skipped'
      let status: number | undefined
      let terminal = false
      try {
        const mail = openMail(current.payload, key)
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST', signal: AbortSignal.timeout(5000), redirect: 'error',
          headers: {
            Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
            'Idempotency-Key': `football-auth/${job.tokenHash}`,
          },
          body: JSON.stringify({ from, to: [mail.to], subject: mail.subject, text: mail.text }),
        })
        status = response.status
        if (response.ok) {
          await prisma.authEmailJob.deleteMany({ where })
          console.info('Auth email sent', { delayMs: Date.now() - current.token.createdAt.getTime() })
          return 'sent'
        }
        terminal = status >= 400 && status < 500 && ![408, 409, 429].includes(status)
      } catch {
        // A retry reuses the provider idempotency key, including after ambiguous timeouts.
      }
      if (terminal || job.attempts >= 5) {
        await prisma.authEmailJob.deleteMany({ where })
      } else {
        await prisma.authEmailJob.updateMany({
          where, data: { availableAt: new Date(Date.now() + 30_000 * 2 ** (job.attempts - 1)) },
        })
      }
      console.warn('Auth email delivery failed', { status, attempt: job.attempts, terminal: terminal || job.attempts >= 5 })
      return 'failed'
    })))
  }
  return {
    sent: outcomes.filter((status) => status === 'sent').length,
    failed: outcomes.filter((status) => status === 'failed').length,
  }
}
