import { setTimeout } from 'node:timers/promises'

const hour = 60 * 60_000

export class AnalyticsBudgetReached extends Error {
  constructor(readonly reason: 'run-budget' | 'provider-quota', readonly retryMs = 0) {
    super(reason)
  }
}

function retryAfter(headers: Headers) {
  const value = headers.get('retry-after')
  if (!value) return hour
  const seconds = Number(value)
  const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(wait) ? Math.max(60_000, wait) : hour
}

export function analyticsRequests(budget: number, intervalMs = 0) {
  let count = 0
  let quota = Infinity
  let retryMs = hour
  let nextRequest = 0

  async function attempt(url: URL, init: RequestInit) {
    if (quota <= 0) throw new AnalyticsBudgetReached('provider-quota', retryMs)
    if (count >= budget) throw new AnalyticsBudgetReached('run-budget')
    if (nextRequest > Date.now()) await setTimeout(nextRequest - Date.now())
    nextRequest = Date.now() + intervalMs
    count++
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(18_000) })
    const remaining = response.headers.get('x-daily-quota-remaining') ?? response.headers.get('x-quota-remaining') ?? response.headers.get('x-ratelimit-requests-remaining')
    if (remaining !== null && Number.isFinite(Number(remaining))) quota = Number(remaining)
    retryMs = retryAfter(response.headers)
    if (response.status === 429) throw new AnalyticsBudgetReached('provider-quota', retryMs)
    return response
  }

  return {
    get count() { return count },
    async request(url: URL, init: RequestInit) {
      try {
        const response = await attempt(url, init)
        if (![502, 503, 504].includes(response.status)) return response
        await response.body?.cancel()
      } catch (error) {
        if (!(error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError'))) throw error
      }
      await setTimeout(1200)
      return attempt(url, init)
    },
  }
}
