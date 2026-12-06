import { AsyncLocalStorage } from 'node:async_hooks'
import { collectQueryTiming, queryTimingEnabled } from '@app/database/src/query-timing'

const calls = new AsyncLocalStorage<{ attempts: number; predictionFits: number; predictionFitMs: number }>()

export function fetchProvider(url: string | URL, options?: RequestInit): Promise<Response> {
  const measurement = calls.getStore()
  if (measurement) measurement.attempts++
  return fetch(url, options)
}

export function timePredictionFit<T>(run: () => T): T {
  const measurement = queryTimingEnabled ? calls.getStore() : undefined
  if (!measurement) return run()
  measurement.predictionFits++
  const start = performance.now()
  try {
    return run()
  } finally {
    measurement.predictionFitMs += performance.now() - start
  }
}

export async function measureProviderCalls(run: () => Promise<Response>): Promise<Response> {
  const start = performance.now()
  const measurement = { attempts: 0, predictionFits: 0, predictionFitMs: 0 }
  const execute = () => calls.run(measurement, run)
  const query = queryTimingEnabled ? await collectQueryTiming(execute) : undefined
  const response = query?.result ?? await execute()
  const metrics = [
    `app;dur=${(performance.now() - start).toFixed(1)}`,
    `provider;desc="${measurement.attempts}"`,
  ]
  if (query) {
    metrics.push(
      `db;dur=${query.durationMs.toFixed(2)};desc="${query.count}"`,
      `prediction-fit;dur=${measurement.predictionFitMs.toFixed(2)};desc="${measurement.predictionFits}"`,
    )
  }
  response.headers.append('Server-Timing', metrics.join(', '))
  return response
}
