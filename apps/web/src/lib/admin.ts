export const MAX_STAR_BALANCE = 10_000
export const starActions = ['grant-stars', 'revoke-stars'] as const
export const adminRoles = ['USER', 'ADMIN'] as const
export const adminSections = ['overview', 'users', 'comments', 'operations'] as const
export type AdminRole = typeof adminRoles[number]
export type AdminSection = typeof adminSections[number]

export type AdminOverview = {
  accounts: number
  verifiedAccounts: number
  activeSessions: number
  comments: number
  pushSubscriptions: number
  pushPending: number
  pushWithRetries: number
  liveCheckedAt: string | null
}

export type AdminUser = {
  id: string
  email: string
  username: string | null
  role: AdminRole
  verified: boolean
  createdAt: string
  activeSessions: number
  stars: number
}

export type AdminComment = {
  id: number
  matchId: number
  body: string
  author: string | null
  home: string
  away: string
  createdAt: string
}

export type AdminList<T> = { rows: T[]; hasMore: boolean }
export type AdminUserAction =
  | { action: 'role'; role: AdminRole; expectedRole: AdminRole }
  | { action: 'revoke-sessions' }
  | { action: typeof starActions[number]; amount: number; requestId: string }
