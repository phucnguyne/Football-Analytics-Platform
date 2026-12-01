const callbackOrigin = 'https://callback.invalid'
const authPath = /^\/(?:api|login|register|forgot-password|verify-email|reset-password)(?:\/|$)/i

export const accountLoginErrors = {
  verification: 'AccountVerificationRequired',
  support: 'AccountSupportRequired',
} as const

export function safeCallbackPath(value: unknown): string {
  if (typeof value !== 'string' || value.length > 1024 ||
      !value.startsWith('/') || /^\/\//.test(value) || /[\\\u0000-\u0020\u007f]/.test(value)) return '/'
  try {
    const target = new URL(value, callbackOrigin)
    const path = decodeURIComponent(target.pathname)
    if (target.origin !== callbackOrigin || path.startsWith('//') ||
        /[\\\u0000-\u0020\u007f]/.test(path) || authPath.test(path) ||
        ['token', 'callbackurl'].some((name) =>
          [...target.searchParams.keys(), ...new URLSearchParams(target.hash.slice(1)).keys()]
            .some((key) => key.toLowerCase() === name))) return '/'
    return target.pathname + target.search + target.hash
  } catch {
    return '/'
  }
}

export function loginLink(path: string) {
  return `/login?callbackUrl=${encodeURIComponent(safeCallbackPath(path))}`
}
