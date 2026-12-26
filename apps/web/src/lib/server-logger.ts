import { randomUUID } from 'node:crypto'

type LogField = string | number | boolean | undefined

function eventRecord(level: 'warn' | 'error', event: string, fields: Record<string, LogField>) {
  return JSON.stringify({
    ...fields,
    level,
    service: 'web',
    event,
    timestamp: new Date().toISOString(),
    requestId: randomUUID(),
  })
}

export function logServerError(event: string, fields: Record<string, LogField>) {
  console.error(eventRecord('error', event, fields))
}

export function logSecurityWarning(event: string, fields: Record<string, LogField>) {
  console.warn(eventRecord('warn', event, fields))
}
