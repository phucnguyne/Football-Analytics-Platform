import type { DefaultSession } from 'next-auth'

type AccountRole = 'USER' | 'ADMIN'

declare module 'next-auth' {
  interface User {
    credentialVersion: number
  }
  interface Session {
    sessionId: string
    adminPath?: '/admin'
    user: {
      id: string
      role: AccountRole
    } & DefaultSession['user']
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    sid?: string
    sessionId?: string
    role?: AccountRole
    absoluteExpires?: number
  }
}
