import 'server-only'
import { constants, createDecipheriv, privateDecrypt } from 'node:crypto'
import prisma from '@app/database/src/client'
import nodemailer from 'nodemailer'
import { logSecurityWarning, logServerInfo } from '@/lib/server-logger'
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

type DeliveryResult = { sent: boolean; status?: number; terminal?: boolean }

function createMailDelivery(): {
  batchSize: number
  send: (mail: AccountMail, tokenHash: string) => Promise<DeliveryResult>
} {
  const gmailUser = process.env.AUTH_MAIL_GMAIL_USER?.trim()
  const gmailPassword = process.env.AUTH_MAIL_GMAIL_APP_PASSWORD?.replace(/\s/g, '')
  if (gmailUser || gmailPassword) {
    if (!gmailUser || !gmailPassword) throw new Error('Gmail SMTP credentials are incomplete')
    const senderDomain = gmailUser.slice(gmailUser.lastIndexOf('@') + 1)
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user: gmailUser, pass: gmailPassword },
      connectionTimeout: 5_000, greetingTimeout: 5_000, dnsTimeout: 5_000, socketTimeout: 10_000,
      disableFileAccess: true, disableUrlAccess: true,
    })
    return {
      batchSize: 4,
      async send(mail, tokenHash) {
        try {
          const result = await transport.sendMail({
            ...mail,
            from: { name: 'Football Analytics', address: gmailUser },
            messageId: `<football-auth.${tokenHash}@${senderDomain}>`,
          })
          return { sent: result.accepted.length > 0 }
        } catch (error) {
          if (typeof error !== 'object' || !error || !('responseCode' in error) || typeof error.responseCode !== 'number') {
            return { sent: false }
          }
          const status = error.responseCode
          const terminal = status >= 500 && status < 600 && 'command' in error && error.command === 'RCPT TO'
          return { sent: false, status, terminal }
        }
      },
    }
  }

  const from = process.env.AUTH_MAIL_FROM
  const apiKey = process.env.RESEND_API_KEY
  if (!from || !apiKey) throw new Error('Auth email worker not configured')
  return {
    batchSize: 20,
    async send(mail, tokenHash) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(5000), redirect: 'error',
        headers: {
          Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
          'Idempotency-Key': `football-auth/${tokenHash}`,
        },
        body: JSON.stringify({ from, to: [mail.to], subject: mail.subject, text: mail.text }),
      })
      const status = response.status
      return { sent: response.ok, status, terminal: status >= 400 && status < 500 && ![408, 409, 429].includes(status) }
    },
  }
}

export async function sendAccountEmails() {
  const key = process.env.AUTH_MAIL_PRIVATE_KEY
  if (!key) throw new Error('Auth email worker not configured')
  const delivery = createMailDelivery()

  // An expired token deletes its payload through the foreign key.
  await prisma.authToken.deleteMany({ where: { expiresAt: { lte: new Date() } } })
  const jobs = await prisma.$queryRaw<{ tokenHash: string; attempts: number; availableAt: Date }[]>`
    WITH pending AS (
      SELECT j."tokenHash" FROM public.auth_email_jobs j
      JOIN public.auth_tokens t ON t.hash = j."tokenHash"
      WHERE j."availableAt" <= CURRENT_TIMESTAMP AND t."consumedAt" IS NULL
        AND t."expiresAt" > CURRENT_TIMESTAMP
      ORDER BY j."availableAt" LIMIT ${delivery.batchSize} FOR UPDATE OF j SKIP LOCKED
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
      let result: DeliveryResult = { sent: false }
      try {
        result = await delivery.send(openMail(current.payload, key), job.tokenHash)
        if (result.sent) {
          await prisma.authEmailJob.deleteMany({ where })
          logServerInfo('auth_email_sent', { delayMs: Date.now() - current.token.createdAt.getTime() })
          return 'sent'
        }
      } catch {
        // A retry reuses the same message identifier.
      }
      const terminal = Boolean(result.terminal) || job.attempts >= 5
      if (terminal) {
        await prisma.authEmailJob.deleteMany({ where })
      } else {
        await prisma.authEmailJob.updateMany({
          where, data: { availableAt: new Date(Date.now() + 30_000 * 2 ** (job.attempts - 1)) },
        })
      }
      logSecurityWarning('auth_email_delivery_failed', { status: result.status, attempt: job.attempts, terminal })
      return 'failed'
    })))
  }
  return {
    sent: outcomes.filter((status) => status === 'sent').length,
    failed: outcomes.filter((status) => status === 'failed').length,
  }
}
