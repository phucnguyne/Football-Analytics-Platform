import 'server-only'
import type { AuthPurpose } from '@app/database'
import { env } from '@/lib/env'

export const emailVerificationRequired = () => process.env.AUTH_REQUIRE_VERIFIED === 'true'
export const publicRegistrationEnabled = () => emailVerificationRequired() && process.env.AUTH_PUBLIC_REGISTRATION === 'true'
export const argonWritesEnabled = () => process.env.AUTH_ARGON2_WRITES === 'true'

export function accountLinksEnabled(purpose: AuthPurpose) {
  const origin = new URL(env.NEXTAUTH_URL)
  const secureOrigin = origin.protocol === 'https:' || env.NODE_ENV !== 'production'
  return secureOrigin && !!process.env.AUTH_MAIL_PUBLIC_KEY && (
    purpose === 'LEGACY_VERIFY' ||
    (argonWritesEnabled() && (purpose === 'RESET' || publicRegistrationEnabled()))
  )
}
