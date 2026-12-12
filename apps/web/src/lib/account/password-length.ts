export const newPasswordLength = { min: 8, max: 128 }

export function hasValidNewPasswordLength(password: string) {
  const length = Array.from(password).length
  return length >= newPasswordLength.min && length <= newPasswordLength.max
}
