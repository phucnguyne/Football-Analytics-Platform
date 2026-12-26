import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { authenticator } from 'otplib'

const stepSeconds = 30

function encryptionKey() {
  const key = process.env.ADMIN_MFA_KEY
  if (!key || !/^[a-fA-F0-9]{64}$/.test(key)) throw new Error('ADMIN_MFA_KEY must be a 32-byte hex key')
  return Buffer.from(key, 'hex')
}

export function encryptAdminSecret(userId: string, secret: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  cipher.setAAD(Buffer.from(userId, 'utf8'))
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url')
}

export function verifyAdminCode(userId: string, encryptedSecret: string, code: string, lastAcceptedStep: number) {
  const payload = Buffer.from(encryptedSecret, 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), payload.subarray(0, 12))
  decipher.setAAD(Buffer.from(userId, 'utf8'))
  decipher.setAuthTag(payload.subarray(12, 28))
  const secret = Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8')
  const epoch = Date.now()
  const verifier = authenticator.clone({ epoch, step: stepSeconds, window: [1, 0] })
  const offset = verifier.checkDelta(code, secret)
  if (offset === null) return null
  const step = Math.floor(epoch / (stepSeconds * 1000)) + offset
  return step > lastAcceptedStep ? step : null
}
