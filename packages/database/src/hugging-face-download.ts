const hub = 'https://huggingface.co'
const redirects = new Set([301, 302, 303, 307, 308])
const storageOrigins = new Set([
  'https://cdn-lfs.huggingface.co',
  'https://cdn-lfs.hf.co',
  'https://cdn-lfs-us-1.hf.co',
  'https://cdn-lfs-eu-1.hf.co',
  'https://cas-bridge.xethub.hf.co',
])

export async function fetchHuggingFaceDataset(url: string, token?: string, options?: RequestInit) {
  let target = new URL(url)
  if (target.origin !== hub || target.username || target.password || target.hash ||
    !/^\/(?:api\/)?datasets\//.test(target.pathname)) {
    throw new Error('Invalid Hugging Face dataset URL')
  }

  const signal = AbortSignal.timeout(5000)
  const headers = new Headers({ Accept: 'application/json' })
  if (token) headers.set('Authorization', `Bearer ${token}`)
  for (let depth = 0; depth <= 4; depth++) {
    const response = await fetch(target, { ...options, headers: new Headers(headers), redirect: 'manual', signal })
    if (!redirects.has(response.status)) return response
    const location = response.headers.get('Location')
    await response.body?.cancel()
    if (!location) throw new Error('Missing Hugging Face redirect location')
    target = new URL(location, target)
    if (target.username || target.password || target.hash ||
      (target.origin !== hub && !storageOrigins.has(target.origin))) {
      throw new Error('Unexpected Hugging Face download origin')
    }
    if (target.origin !== hub) headers.delete('Authorization')
  }
  throw new Error('Too many Hugging Face redirects')
}
