import { z } from 'zod'

export function normalizeEmail(email: string) {
  return email.replace(/^[ \t\r\n\v\f]+|[ \t\r\n\v\f]+$/g, '')
    .replace(/[A-Z]/g, (letter) => letter.toLowerCase())
}

export const accountEmail = z.string().max(512).transform(normalizeEmail)
  .pipe(z.string().max(254).email())
