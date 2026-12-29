import 'server-only'
import { createHash } from 'node:crypto'
import { hash, verify } from '@node-rs/argon2'
import bcrypt from 'bcryptjs'
import { hasValidNewPasswordLength } from './password-length'

const dummyBcrypt = '$2a$12$laHubqfXPTnNjGEGecyZseOwMS5lVMJi.s4CdZeF.Zsr29nAoQ2jW'
const dummyArgon = '$argon2id$v=19$m=19456,t=2,p=1$aUP03QOIq+tZdxraFnhp5w$vO7ZGx0FkDdGNL2kCWMWw5+D6ymhu/TcyQK9wdT+oDs'
const argonOptions = { memoryCost: 19 * 1024, timeCost: 2, parallelism: 1 }
export const isBcrypt = (value: string) => /^\$2[aby]\$/.test(value)

async function measureArgon<T>(operation: 'hash' | 'verify', task: () => Promise<T>) {
  const start = performance.now()
  const result = await task()
  if (process.env.AUTH_KDF_METRICS === 'true') {
    console.info('Auth Argon2id', { operation, durationMs: Math.round(performance.now() - start) })
  }
  return result
}

export async function verifyPassword(password: string, encoded?: string | null) {
  const argon = encoded?.startsWith('$argon2id$')
  const legacy = !!encoded && isBcrypt(encoded) && Buffer.byteLength(password) <= 72
  // Keep unknown, legacy and migrated identities on comparable verifier paths.
  const [bcryptMatches, argonMatches] = await Promise.all([
    bcrypt.compare(legacy ? password : '', legacy ? encoded : dummyBcrypt),
    measureArgon('verify', () => verify(argon ? encoded! : dummyArgon, password)),
  ])
  return argon ? argonMatches : legacy && bcryptMatches
}

export function hashPassword(password: string) {
  return measureArgon('hash', () => hash(password, argonOptions))
}

export async function getNewPasswordError(password: string): Promise<'invalidPasswordLength' | 'invalidPassword' | undefined> {
  if (!hasValidNewPasswordLength(password)) return 'invalidPasswordLength'

  // Pwned Passwords uses a SHA-1 digest for range lookup. Credentials are stored at hashPassword.
  const digest = createHash('sha1').update(password).digest('hex').toUpperCase()
  const response = await fetch(`https://api.pwnedpasswords.com/range/${digest.slice(0, 5)}`, {
    headers: { 'Add-Padding': 'true' }, cache: 'no-store',
    signal: AbortSignal.timeout(4000), redirect: 'error',
  })
  if (!response.ok) throw new Error('Password blocklist unavailable')
  const data = await response.text()
  if (!/^[A-F0-9]{35}:\d+\r?$/m.test(data)) throw new Error('Invalid password blocklist response')
  const compromised = data.split(/\r?\n/).some((line) => {
    const [suffix, count] = line.split(':')
    return suffix === digest.slice(5) && Number(count) > 0
  })
  if (compromised) return 'invalidPassword'
}
