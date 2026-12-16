import { describe, expect, it } from 'vitest'
import { scrubLine } from '../../scripts/spike/scrub'

const ctx = { cwd: 'C:\\Users\\jdoe\\proj\\app', home: 'C:\\Users\\jdoe', username: 'jdoe' }

describe('scrubLine', () => {
  it('keeps titles and urls, and respects a trailing path boundary', () => {
    const out = JSON.parse(scrubLine(JSON.stringify({ title: 'why jdoe boils', url: 'https://x.example/jdoe@2x.png', p: 'C:\\Users\\jdoe2\\x' }), ctx))
    expect(out).toEqual({ title: 'why jdoe boils', url: 'https://x.example/jdoe@2x.png', p: 'C:\\Users\\jdoe2\\x' })
  })

  it('does not throw on deeply nested input', () => {
    const deep = '['.repeat(20000) + ']'.repeat(20000)
    expect(() => scrubLine(deep, ctx)).not.toThrow()
  })

  it('replaces cwd, home and username in both slash styles', () => {
    const json = JSON.stringify({
      a: 'C:\\Users\\jdoe\\proj\\app\\x',
      b: 'C:/Users/jdoe/y',
      c: 'user jdoe here'
    })
    const out = scrubLine(json, ctx)
    expect(JSON.parse(out)).toEqual({ a: '<CWD>\\x', b: '<HOME>/y', c: 'user <USER> here' })
    const text = scrubLine(
      'at C:\\\\Users\\\\jdoe\\\\proj\\\\app and C:/Users/jdoe/proj/app by jdoe',
      ctx
    )
    expect(text).toBe('at <CWD> and <CWD> by <USER>')
    expect(scrubLine('jdoes stays', ctx)).toBe('jdoes stays')
  })

  it('replaces emails', () => {
    expect(scrubLine('mail me at a.b+c@example.co.uk now', ctx)).toBe('mail me at <EMAIL> now')
    expect(JSON.parse(scrubLine(JSON.stringify({ m: 'x@y.com' }), ctx))).toEqual({ m: '<EMAIL>' })
  })

  it('replaces session_id and uuid', () => {
    const out = JSON.parse(
      scrubLine(JSON.stringify({ session_id: 'abc', n: { uuid: 'u-1' }, k: 1 }), ctx)
    )
    expect(out).toEqual({ session_id: '<ID>', n: { uuid: '<ID>' }, k: 1 })
  })

  it('removes credential-like keys at any depth', () => {
    const input = {
      apiKey: 1,
      api_key: 2,
      authorization: 3,
      token: 4,
      email: 5,
      account: 6,
      organization: 7,
      oauthToken: 8,
      keep: { deep: [{ token: 'x', oauth_id: 'y', ok: true }] }
    }
    const line = scrubLine(JSON.stringify(input), ctx)
    expect(line).not.toContain('\n')
    expect(JSON.parse(line)).toEqual({ keep: { deep: [{ ok: true }] } })
  })

  it('keeps titles and URLs byte-identical', () => {
    const title = 'Ünïcode “Title” — React & Vite'
    const url = 'https://example.com/a/b?q=1&x=%20y#frag'
    const line = JSON.stringify({ results: [{ title, url, text: 'snippet' }] })
    expect(scrubLine(line, ctx)).toBe(line)
  })
})
