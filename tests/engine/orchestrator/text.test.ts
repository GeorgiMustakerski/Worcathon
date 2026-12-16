import { describe, expect, it } from 'vitest'
import { clampExcerpt, stripUrls } from '../../../src/engine/orchestrator/text'

describe('clampExcerpt', () => {
  it('collapses whitespace and trims', () => {
    expect(clampExcerpt('  a \n\t b  ')).toBe('a b')
  })
  it('cuts at 600 chars on a word boundary with an ellipsis', () => {
    const out = clampExcerpt('word '.repeat(300))
    expect(out.endsWith('…')).toBe(true)
    expect(out.length).toBeLessThanOrEqual(601)
    expect(out.slice(0, -1).endsWith('word')).toBe(true)
  })
  it('leaves short text alone', () => {
    expect(clampExcerpt('short')).toBe('short')
  })
})

describe('stripUrls', () => {
  it('removes http, https and www links', () => {
    const out = stripUrls('see http://a.com/x and https://b.org/y?q=1 or www.c.net/z now')
    expect(out).toBe('see [link removed] and [link removed] or [link removed] now')
  })
})
