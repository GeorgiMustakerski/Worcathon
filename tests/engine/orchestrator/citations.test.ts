import { describe, expect, it } from 'vitest'
import type { SearchResult } from '../../../src/engine/search'
import { filterCitations } from '../../../src/engine/orchestrator/citations'
import type { JudgeOutput } from '../../../src/engine/model/types'

function r(url: string, extra: Partial<SearchResult> = {}): SearchResult {
  return {
    title: 'T ' + url, url, normalizedUrl: url, excerpt: null, excerptField: null,
    publisher: 'pub', publishedAt: null, ...extra
  }
}
type A = JudgeOutput['assessments']

describe('filterCitations', () => {
  const a = r('https://example.com/a', { excerpt: 'raw', publishedAt: '2024-01-01' })
  it('drops URLs not retrieved and unparseable ones, counting them', () => {
    const out = filterCitations(
      [
        { url: 'https://nope.com/x', stance: 'supports', strength: 'strong' },
        { url: 'not a url', stance: 'supports', strength: 'strong' }
      ], [a], new Map())
    expect(out.supporting).toEqual([])
    expect(out.dropped).toBe(2)
  })
  it('matches by normalizeResultUrl and keeps retrieved spelling; fields only from result', () => {
    const out = filterCitations(
      [{ url: 'HTTPS://WWW.Example.com/a/', stance: 'supports', strength: 'weak' }],
      [r('https://example.com/a', { normalizedUrl: 'https://example.com/a', excerpt: 'raw', publishedAt: '2024-01-01' })],
      new Map())
    expect(out.supporting[0]!.evidence).toEqual({
      title: 'T https://example.com/a', url: 'https://example.com/a', excerpt: 'raw',
      publisher: 'pub', publishedAt: '2024-01-01'
    })
  })
  it('omits publishedAt when null; excerpt is fetched or empty, never model text', () => {
    const b = r('https://example.com/b')
    const none = filterCitations([{ url: b.url, stance: 'supports', strength: 'weak' }], [b], new Map())
    expect(none.supporting[0]!.evidence.excerpt).toBe('')
    expect('publishedAt' in none.supporting[0]!.evidence).toBe(false)
    const got = filterCitations([{ url: b.url, stance: 'supports', strength: 'weak' }], [b], new Map([[b.normalizedUrl, 'fetched']]))
    expect(got.supporting[0]!.evidence.excerpt).toBe('fetched')
  })
  it('hides irrelevant, drops contradictory from both, keeps first duplicate', () => {
    const b = r('https://example.com/b')
    const c = r('https://example.com/c')
    const as: A = [
      { url: a.url, stance: 'irrelevant', strength: 'strong' },
      { url: b.url, stance: 'supports', strength: 'strong' },
      { url: b.url, stance: 'contradicts', strength: 'strong' },
      { url: c.url, stance: 'supports', strength: 'weak' },
      { url: c.url, stance: 'supports', strength: 'strong' }
    ]
    const out = filterCitations(as, [a, b, c], new Map())
    expect(out.supporting.map((s) => s.evidence.url)).toEqual([c.url])
    expect(out.supporting[0]!.strength).toBe('weak')
    expect(out.contradicting).toEqual([])
    expect(out.dropped).toBe(1)
  })
  it('orders strong, moderate, weak with ties in retrieval order', () => {
    const rs = ['1', '2', '3', '4'].map((n) => r('https://example.com/' + n))
    const out = filterCitations([
      { url: rs[3]!.url, stance: 'contradicts', strength: 'weak' },
      { url: rs[2]!.url, stance: 'contradicts', strength: 'strong' },
      { url: rs[1]!.url, stance: 'contradicts', strength: 'moderate' },
      { url: rs[0]!.url, stance: 'contradicts', strength: 'strong' }
    ], rs, new Map())
    expect(out.contradicting.map((s) => s.evidence.url)).toEqual([rs[0]!.url, rs[2]!.url, rs[1]!.url, rs[3]!.url])
  })
})
