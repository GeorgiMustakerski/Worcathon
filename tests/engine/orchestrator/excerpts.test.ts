import { describe, expect, it } from 'vitest'
import type { SearchResult } from '../../../src/engine/search'
import { fillMissingExcerpts, noExcerptFetcher, type ExcerptFetcher } from '../../../src/engine/orchestrator/excerpts'

function r(n: number, excerpt: string | null): SearchResult {
  const url = `https://example.com/${n}`
  return { title: `t${n}`, url, normalizedUrl: url, excerpt, excerptField: null, publisher: 'example.com', publishedAt: null }
}

describe('fillMissingExcerpts', () => {
  it('fetches only null excerpts and clamps text', async () => {
    const seen: string[] = []
    const f: ExcerptFetcher = { fetchExcerpt: async (u) => { seen.push(u); return '  hi   there ' } }
    const out = await fillMissingExcerpts([r(1, 'x'), r(2, null)], f, {})
    expect(seen).toEqual(['https://example.com/2'])
    expect(out.excerpts.get('https://example.com/2')).toBe('hi there')
    expect(out.fetched).toBe(1)
  })
  it('errors and nulls give title only', async () => {
    const f: ExcerptFetcher = {
      fetchExcerpt: async (u) => { if (u.endsWith('/1')) throw new Error('x'); return null }
    }
    const out = await fillMissingExcerpts([r(1, null), r(2, null)], f, {})
    expect(out.excerpts.size).toBe(0)
    expect(out.fetched).toBe(0)
  })
  it('budget stops slow fetches', async () => {
    const f: ExcerptFetcher = {
      fetchExcerpt: (_u, { signal }) => new Promise((res) => { signal.addEventListener('abort', () => res('late')) })
    }
    const out = await fillMissingExcerpts([r(1, null)], f, { budgetMs: 20 })
    expect(out.excerpts.size).toBe(0)
  })
  it('respects maxFetches and concurrency', async () => {
    let active = 0
    let peak = 0
    let calls = 0
    const f: ExcerptFetcher = {
      fetchExcerpt: async () => {
        calls++; active++; peak = Math.max(peak, active)
        await new Promise((x) => setTimeout(x, 5))
        active--
        return 'ok'
      }
    }
    const rs = Array.from({ length: 20 }, (_, i) => r(i, null))
    const out = await fillMissingExcerpts(rs, f, { maxFetches: 6, concurrency: 2 })
    expect(calls).toBe(6)
    expect(peak).toBeLessThanOrEqual(2)
    expect(out.fetched).toBe(6)
  })
  it('noExcerptFetcher fetches nothing', async () => {
    const out = await fillMissingExcerpts([r(1, null)], noExcerptFetcher, {})
    expect(out.excerpts.size).toBe(0)
    expect(out.fetched).toBe(0)
  })
})
