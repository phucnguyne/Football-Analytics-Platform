export function shareInFlight<T>(pending: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  const existing = pending.get(key)
  if (existing) return existing

  const result = load().finally(() => { pending.delete(key) })
  pending.set(key, result)
  return result
}
