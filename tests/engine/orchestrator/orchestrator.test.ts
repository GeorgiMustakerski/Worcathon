import { describe, expect, it, vi } from 'vitest'
import { mapScoreToBand } from '../../../src/engine/contract/bands'
import { VerificationResultSchema } from '../../../src/engine/contract/schemas'
import { SearchError, type SearchErrorKind } from '../../../src/engine/cli/errors'
import { ModelError, type JudgeOutput, type ModelAdapter, type TriageOutput } from '../../../src/engine/model'
import { createOrchestrator, type CheckStage } from '../../../src/engine/orchestrator'
import type { SearchAdapter, SearchOutcome, SearchResult } from '../../../src/engine/search'

const res = (n: number, excerpt: string | null = 'raw excerpt'): SearchResult => ({
  title: `Title ${n}`,
  url: `https://site${n}.example/page`,
  normalizedUrl: `https://site${n}.example/page`,
  excerpt,
  excerptField: excerpt,
  publisher: `site${n}.example`,
  publishedAt: null
})
const outcome = (results: SearchResult[]): SearchOutcome => ({
  results, provider: 'claude-cli', searchesRun: 1, cliVersion: '2.1.332', cliVersionMatchesPinned: true
})
const judgeOut = (over: Partial<JudgeOutput> = {}): JudgeOutput => ({
  verifiable: true,
  assessments: [{ url: res(1).url, stance: 'supports', strength: 'strong' }],
  score: 9,
  explanation: 'Sources agree. See https://x.example/a for more.',
  limitations: ['Check https://y.example too.'],
  ...over
})

function setup(opts: {
  triage?: TriageOutput
  results?: SearchResult[]
  judge?: Array<JudgeOutput | Error>
  searchError?: Error
} = {}) {
  const search = vi.fn(async () => {
    if (opts.searchError) throw opts.searchError
    return outcome(opts.results ?? [res(1), res(2)])
  })
  const triage = vi.fn(async () => opts.triage ?? { verifiable: true, reason: 'verifiable' as const })
  const queue = [...(opts.judge ?? [judgeOut()])]
  const judge = vi.fn(async () => {
    const next = queue.length > 1 ? queue.shift()! : queue[0]!
    if (next instanceof Error) throw next
    return next
  })
  const adapter: SearchAdapter = { id: 'claude-cli', search }
  const model: ModelAdapter = { id: 'claude-cli', triage, judge }
  const now = new Date('2026-01-02T03:04:05.000Z')
  const orch = createOrchestrator({ search: adapter, model, now: () => now })
  return { orch, search, triage, judge }
}

describe('orchestrator', () => {
  it('unverifiable claim yields na and never searches', async () => {
    const t = setup({ triage: { verifiable: false, reason: 'opinion' } })
    const out = await t.orch.check({ claim: 'Pizza is best' })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.result.label).toBe('na')
    expect(out.result.score).toBeNull()
    expect(out.result.explanation).toBe('This is an opinion, so it cannot be checked against evidence.')
    expect(out.result.limitations).toEqual(['CHECKFY did not search, because the claim cannot be checked against evidence.'])
    expect(t.search).not.toHaveBeenCalled()
  })

  it('zero results is an na result, not an error, with no judge call', async () => {
    const t = setup({ results: [] })
    const out = await t.orch.check({ claim: 'x' })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.result.explanation).toBe('No sources were found for this claim.')
    expect(out.result.limitations).toEqual(['The web search returned no results.'])
    expect(t.judge).not.toHaveBeenCalled()
  })

  it('label comes from the score and both lists are present', async () => {
    const t = setup()
    const out = await t.orch.check({ claim: '  trimmed claim  ' })
    if (!out.ok) throw new Error('expected ok')
    expect(out.result.claim).toBe('trimmed claim')
    expect(out.result.score).toBe(9)
    expect(out.result.label).toBe('strong-for')
    expect(out.result.label).toBe(mapScoreToBand(out.result.score))
    expect(out.result.supporting).toHaveLength(1)
    expect(out.result.contradicting).toEqual([])
    expect(VerificationResultSchema.safeParse(out.result).success).toBe(true)
    expect(out.meta).toMatchObject({ searchesRun: 1, retrievedCount: 2, droppedCitations: 0, cliVersion: '2.1.332', cliVersionMatchesPinned: true })
  })

  it('explanation and limitations carry no URLs; checkedAt is the injected time', async () => {
    const out = await setup().orch.check({ claim: 'x' })
    if (!out.ok) throw new Error('expected ok')
    expect(`${out.result.explanation} ${out.result.limitations.join(' ')}`).not.toMatch(/https?:\/\//)
    expect(out.result.checkedAt).toBe('2026-01-02T03:04:05.000Z')
  })

  it('adds the no-excerpt limitation for title-only evidence', async () => {
    const out = await setup({ results: [res(1, null), res(2)] }).orch.check({ claim: 'x' })
    if (!out.ok) throw new Error('expected ok')
    expect(out.result.limitations).toContain('1 source had no excerpt, so only their titles were used.')
  })

  it('retries once after an inconsistent judgement', async () => {
    const bad = judgeOut({ score: null, assessments: [
      { url: res(1).url, stance: 'supports', strength: 'strong' },
      { url: res(2).url, stance: 'contradicts', strength: 'strong' }
    ] })
    const t = setup({ judge: [bad, judgeOut()] })
    const out = await t.orch.check({ claim: 'x' })
    expect(out.ok).toBe(true)
    expect(t.judge).toHaveBeenCalledTimes(2)
  })

  it('two inconsistent judgements become schema-invalid', async () => {
    const bad = judgeOut({ score: 2 })
    const t = setup({ judge: [bad] })
    const out = await t.orch.check({ claim: 'x' })
    expect(out).toEqual({ ok: false, error: { kind: 'schema-invalid', retryable: true } })
    expect(t.judge).toHaveBeenCalledTimes(2)
  })

  it('inconsistent with dropped citations is na without a retry', async () => {
    const bad = judgeOut({ score: 2, assessments: [
      { url: res(1).url, stance: 'supports', strength: 'strong' },
      { url: 'https://unretrieved.example/p', stance: 'contradicts', strength: 'strong' }
    ] })
    const t = setup({ judge: [bad] })
    const out = await t.orch.check({ claim: 'x' })
    if (!out.ok) throw new Error('expected ok')
    expect(t.judge).toHaveBeenCalledTimes(1)
    expect(out.result.label).toBe('na')
    expect(out.result.limitations[0]).toBe('Some cited sources were not among the retrieved results and were removed.')
    expect(out.result.limitations).toContain('1 cited source was removed because they were not among the search results.')
    expect(out.meta.droppedCitations).toBe(1)
  })

  it('a model schema-invalid error has no label or score', async () => {
    const out = await setup({ judge: [new ModelError('schema-invalid')] }).orch.check({ claim: 'x' })
    expect(out).toEqual({ ok: false, error: { kind: 'schema-invalid', retryable: true } })
  })

  it.each(['cli-missing', 'signed-out', 'limit', 'timeout', 'offline', 'cli-failed', 'output-unparseable', 'cancelled'] as SearchErrorKind[])(
    'search error %s maps to the same kind',
    async (kind) => {
      const out = await setup({ searchError: new SearchError(kind) }).orch.check({ claim: 'x' })
      expect(out.ok).toBe(false)
      if (!out.ok) expect(out.error.kind).toBe(kind)
    }
  )

  it('abort before the check is cancelled', async () => {
    const c = new AbortController()
    c.abort()
    const t = setup()
    const out = await t.orch.check({ claim: 'x' }, { signal: c.signal })
    expect(out).toEqual({ ok: false, error: { kind: 'cancelled', retryable: false } })
    expect(t.triage).not.toHaveBeenCalled()
  })

  it('abort during the check is cancelled', async () => {
    const c = new AbortController()
    const t = setup()
    t.search.mockImplementation(async () => {
      c.abort()
      return outcome([res(1)])
    })
    const out = await t.orch.check({ claim: 'x' }, { signal: c.signal })
    expect(out).toEqual({ ok: false, error: { kind: 'cancelled', retryable: false } })
    expect(t.judge).not.toHaveBeenCalled()
  })

  it('reports stages in order', async () => {
    const stages: CheckStage[] = []
    await setup().orch.check({ claim: 'x' }, { onStage: (s) => stages.push(s) })
    expect(stages).toEqual(['triage', 'searching', 'reading-sources', 'weighing'])
  })

  it('rejects empty and over-long claims with a TypeError', async () => {
    const t = setup()
    await expect(t.orch.check({ claim: '   ' })).rejects.toThrow(TypeError)
    await expect(t.orch.check({ claim: 'a'.repeat(2001) })).rejects.toThrow('claim must be 1–2000 characters')
  })
})
