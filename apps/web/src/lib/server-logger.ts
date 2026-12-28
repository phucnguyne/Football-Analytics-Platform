type LogField = string | number | boolean | undefined

function eventRecord(level: 'info' | 'warn' | 'error', event: string, fields: Record<string, LogField>) {
  return JSON.stringify({
    ...fields,
    level,
    service: 'web',
    event,
    timestamp: new Date().toISOString(),
    requestId: globalThis.crypto.randomUUID(),
  })
}

export function logServerInfo(event: string, fields: Record<string, LogField>) {
  console.info(eventRecord('info', event, fields))
}

export function logServerError(event: string, fields: Record<string, LogField>) {
  console.error(eventRecord('error', event, fields))
}

export function logSecurityWarning(event: string, fields: Record<string, LogField>) {
  console.warn(eventRecord('warn', event, fields))
}
