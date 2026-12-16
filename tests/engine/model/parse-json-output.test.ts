import { describe, expect, it } from 'vitest'
import { parseModelJson } from '../../../src/engine/model/parse-json-output'
import { ModelError } from '../../../src/engine/model/types'

describe('parseModelJson', () => {
  it('reads structured_output', () => {
    expect(parseModelJson([{ structured_output: { a: 1 }, result: 'x' }])).toEqual({ a: 1 })
  })
  it('reads JSON in result', () => {
    expect(parseModelJson([{ result: '{"a":2}' }])).toEqual({ a: 2 })
  })
  it('strips one json fence', () => {
    expect(parseModelJson([{ result: '```json\n{"a":3}\n```' }])).toEqual({ a: 3 })
  })
  it('throws schema-invalid when there is no object', () => {
    for (const ev of [[], [{ result: 'nope' }], [{ result: '[1]' }], [{}], ['x']]) {
      expect(() => parseModelJson(ev as unknown[])).toThrow(ModelError)
      try {
        parseModelJson(ev as unknown[])
      } catch (e) {
        expect((e as ModelError).kind).toBe('schema-invalid')
      }
    }
  })
})
