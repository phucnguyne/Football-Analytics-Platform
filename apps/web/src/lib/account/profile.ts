export const profileEditIntervalDays = 7
export const profileNameMaxLength = 60
export const profileEditIntervalMs = profileEditIntervalDays * 24 * 60 * 60_000

export type AccountProfile = {
  displayName: string | null
  nextEditAt: string | null
}

export function toAccountProfile(user: {
  displayName: string | null
  username: string | null
  profileUpdatedAt: Date | null
}): AccountProfile {
  return {
    displayName: user.displayName ?? user.username,
    nextEditAt: user.profileUpdatedAt
      ? new Date(user.profileUpdatedAt.getTime() + profileEditIntervalMs).toISOString() : null,
  }
}
