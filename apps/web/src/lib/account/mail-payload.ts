import 'server-only'
import { constants, createCipheriv, publicEncrypt, randomBytes } from 'node:crypto'

export type AccountMail = { to: string; subject: string; text: string }

export function sealMail(payload: AccountMail) {
  const publicKey = process.env.AUTH_MAIL_PUBLIC_KEY
  if (!publicKey) throw new Error('Missing auth email public key')
  const key = randomBytes(32)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()])
  const wrapped = publicEncrypt({
    key: publicKey.replace(/\\n/g, '\n'), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256',
  }, key)
  return [wrapped, iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url')).join('.')
}
