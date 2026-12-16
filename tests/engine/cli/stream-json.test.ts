import { describe, expect, it } from 'vitest'
import { parseStreamJsonLines } from '../../../src/engine/cli/stream-json'

describe('parseStreamJsonLines', () => {
  it('parses CRLF lines and skips blanks', () => {
    const r = parseStreamJsonLines('{"a":1}\r\n\r\n  \n{"b":2}\r\n')
    expect(r).toEqual({ events: [{ a: 1 }, { b: 2 }], parseErrors: 0 })
  })
  it('counts bad lines and never throws', () => {
    const r = parseStreamJsonLines('{"a":1}\nnot json\n{broken\n')
    expect(r.events).toEqual([{ a: 1 }])
    expect(r.parseErrors).toBe(2)
  })
})
