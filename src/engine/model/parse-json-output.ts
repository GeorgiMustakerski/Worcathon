import { ModelError } from './types'

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function parseModelJson(events: unknown[]): unknown {
  const first = events[0]
  if (!isObject(first)) throw new ModelError('schema-invalid')
  if (isObject(first.structured_output)) return first.structured_output
  if (typeof first.result === 'string') {
    const text = first.result.trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```$/, '')
    try {
      const parsed: unknown = JSON.parse(text)
      if (isObject(parsed)) return parsed
    } catch {
      // fall through
    }
  }
  throw new ModelError('schema-invalid')
}
