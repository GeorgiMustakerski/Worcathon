import { afterEach, describe, expect, it, vi } from 'vitest'
import { SearchError } from '../../../src/engine/cli/errors'
import { ModelError, type ModelAdapter } from '../../../src/engine/model'
import { createOrchestrator } from '../../../src/engine/orchestrator'
import type { SearchAdapter, SearchResult } from '../../../src/engine/search'

const MARKER = 'ZQXJ-UNIQUE-MARKER-7731'
const claim = `The ${MARKER} is tall`
const r: SearchResult = {
  title: 'T', url: 'https://a.example/p', normalizedUrl: 'https://a.example/p', excerpt: 'e', excerptField: 'e', publisher: 'a.example', publishedAt: null
}
const okSearch: SearchAdapter = {
  id: 'claude-cli',
  search: async () => ({ results: [r], provider: 'claude-cli', searchesRun: 1, cliVersion: '2.1.332', cliVersionMatchesPinned: true })
}
const okModel: ModelAdapter = {
  id: 'claude-cli',
  triage: async () => ({ verifiable: true, reason: 'verifiable' }),
  judge: async () => ({
    verifiable: true,
    assessments: [{ url: r.url, stance: 'supports', strength: 'strong' }],
    score: 8, explanation: 'fine', limitations: []
  })
}

afterEach(() => vi.restoreAllMocks())

describe('claim text never leaks into errors or meta', () => {
  const failing: Array<[string, SearchAdapter, ModelAdapter]> = [
    ['search error', { id: 'claude-cli', search: async () => { throw new SearchError('offline') } }, okModel],
    ['triage error', okSearch, { ...okModel, triage: async () => { throw new ModelError('limit') } }],
    ['judge error', okSearch, { ...okModel, judge: async () => { throw new ModelError('schema-invalid') } }],
    ['unexpected throw', okSearch, { ...okModel, judge: async () => { throw new Error(`boom ${claim}`) } }],
    ['inconsistent twice', okSearch, { ...okModel, judge: async () => ({ verifiable: true, assessments: [{ url: r.url, stance: 'supports' as const, strength: 'strong' as const }], score: 2, explanation: '', limitations: [] }) }]
  ]
  it.each(failing)('%s', async (_n, search, model) => {
    const out = await createOrchestrator({ search, model }).check({ claim })
    expect(out.ok).toBe(false)
    if (out.ok) return
    expect(JSON.stringify(out)).not.toContain(MARKER)
    expect(String(out.error)).not.toContain(MARKER)
  })

  it('cancelled', async () => {
    const c = new AbortController()
    c.abort()
    const out = await createOrchestrator({ search: okSearch, model: okModel }).check({ claim }, { signal: c.signal })
    expect(JSON.stringify(out)).not.toContain(MARKER)
  })

  it('meta carries no claim and a full check does not log', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
    const out = await createOrchestrator({ search: okSearch, model: okModel }).check({ claim })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(JSON.stringify(out.meta)).not.toContain(MARKER)
    for (const s of spies) expect(s).not.toHaveBeenCalled()
  })
})
