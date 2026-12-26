export const playerPhotoHosts = ['media.api-sports.io', 'upload.wikimedia.org', 'thumb.wikimedia.org',
  'images.football-data.org', 'cdn.pitchapi.dev'] as const

export function sportsImageSource(source: string | null | undefined, hosts: readonly string[]) {
  if (!source || source.length > 2048 || /[\s\\]/.test(source)) return undefined
  if (source.startsWith('/') && !source.startsWith('//')) return source
  try {
    const url = new URL(source)
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash &&
      hosts.includes(url.hostname)) return url.href
  } catch {
    return undefined
  }
}

export function playerPhotoSource(photo?: string | null): string | undefined {
  return sportsImageSource(photo?.trim(), playerPhotoHosts)
}

export function apiFootballPlayerPhoto(id?: number | null): string | undefined {
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0
    ? `https://media.api-sports.io/football/players/${id}.png` : undefined
}
