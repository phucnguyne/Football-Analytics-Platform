import { AsyncLocalStorage } from 'node:async_hooks'

export const queryTimingEnabled = process.env.PERFORMANCE_QUERY_TIMING === '1'

const queries = new AsyncLocalStorage<{ count: number; durationMs: number }>()

export async function collectQueryTiming<T>(run: () => Promise<T>) {
  const timing = { count: 0, durationMs: 0 }
  const result = await queries.run(timing, run)
  return { result, ...timing }
}

export async function timeQuery<T>(run: () => Promise<T>): Promise<T> {
  const timing = queries.getStore()
  if (!timing) return run()

  timing.count++
  const start = performance.now()
  try {
    return await run()
  } finally {
    timing.durationMs += performance.now() - start
  }
}
