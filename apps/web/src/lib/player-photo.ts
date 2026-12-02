export function playerPhotoSource(photo?: string | null): string | undefined {
  const source = photo?.trim()
  if (!source) return undefined
  if (source.startsWith('/') && !source.startsWith('//') && !/[\s\\]/.test(source)) return source
  try {
    const url = new URL(source)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined
  } catch {
    return undefined
  }
}

export function apiFootballPlayerPhoto(id?: number | null): string | undefined {
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0
    ? `https://media.api-sports.io/football/players/${id}.png` : undefined
}
