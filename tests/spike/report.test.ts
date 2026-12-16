import { describe, expect, it } from 'vitest'
import {
  decideSpikeStatus,
  renderSpikeReport,
  type SpikeClaimRun,
  type SpikeResult
} from '../../scripts/spike/report'
import type { RawShape, SpikeExtraction } from '../../scripts/spike/extract'

const WEB_ONLY = ['WebSearch']

function extraction(count: number, shape: RawShape = 'tool_use_result', initTools: string[] | null = WEB_ONLY): SpikeExtraction {
  return {
    results: Array.from({ length: count }, (_, i) => ({
      title: `T${i}`,
      url: `https://x.example/${i}`,
      excerpt: null,
      excerptField: null,
      publishedField: null,
      shape
    })),
    shapesSeen: [count > 0 ? shape : 'none'],
    initTools,
    cliVersion: '2.0.0',
    modelSummaryPresent: false,
    excerptFieldsSeen: [],
    parseErrors: 0
  }
}

function run(id: string, ex: SpikeExtraction, over: Partial<SpikeClaimRun> = {}): SpikeClaimRun {
  return { id, exitCode: 0, timedOut: false, durationMs: 1000, extraction: ex, stderrClass: 'none', fixture: `f/${id}.jsonl`, ...over }
}

const goodRuns = (): SpikeClaimRun[] => [run('c1', extraction(3)), run('c2', extraction(2)), run('c3', extraction(0))]

describe('decideSpikeStatus', () => {
  it('blocked when CLI missing', () => {
    const r = decideSpikeStatus({ cliFound: false, cliVersion: null, runs: [] })
    expect(r.status).toBe('BLOCKED')
    expect(r.reason).toContain('Install the Claude CLI')
  })

  it('blocked when signed out on 2 of 3', () => {
    const bad = (id: string): SpikeClaimRun => run(id, extraction(0), { exitCode: 1, stderrClass: 'not-signed-in' })
    const r = decideSpikeStatus({ cliFound: true, cliVersion: '2.0.0', runs: [bad('a'), bad('b'), run('c', extraction(1))] })
    expect(r.status).toBe('BLOCKED')
    expect(r.reason).toContain('Sign in with `claude`')
  })

  it('blocked on usage limit on 2 of 3', () => {
    const bad = (id: string): SpikeClaimRun => run(id, extraction(0), { exitCode: 1, stderrClass: 'limit' })
    const r = decideSpikeStatus({ cliFound: true, cliVersion: '2.0.0', runs: [bad('a'), bad('b'), bad('c')] })
    expect(r.status).toBe('BLOCKED')
    expect(r.reason).toContain('Usage limit reached; rerun later')
  })

  it('pass with 2 of 3 claims, same shape, WebSearch-only tools', () => {
    const r = decideSpikeStatus({ cliFound: true, cliVersion: '2.0.0', runs: goodRuns() })
    expect(r.status).toBe('PASS')
  })

  it('fail with 1 of 3', () => {
    const runs = [run('c1', extraction(3)), run('c2', extraction(0)), run('c3', extraction(0))]
    const r = decideSpikeStatus({ cliFound: true, cliVersion: '2.0.0', runs })
    expect(r.status).toBe('FAIL')
    expect(r.reason).toContain('Only 1 of 3 claims returned titles and URLs in raw tool results')
  })

  it('blocked, not failed, when the CLI could not be started', () => {
    const dead = (id: string): SpikeClaimRun =>
      run(id, extraction(0), { exitCode: null, stderrClass: 'other', stderrExcerpt: 'Error: spawn ENOENT' })
    const r = decideSpikeStatus({ cliFound: true, cliVersion: null, runs: [dead('a'), dead('b'), dead('c')] })
    expect(r.status).toBe('BLOCKED')
    expect(r.reason).toContain('could not be started')
    expect(r.reason).toContain('spawn ENOENT')
    expect(r.reason).not.toContain('model text')
  })

  it('fail when no run has raw results', () => {
    const runs = [run('c1', extraction(0)), run('c2', extraction(0)), run('c3', extraction(0))]
    const r = decideSpikeStatus({ cliFound: true, cliVersion: '2.0.0', runs })
    expect(r.status).toBe('FAIL')
    expect(r.reason).toContain('URLs appeared only in model text')
  })

  it('fail when initTools includes Bash', () => {
    const tools = ['WebSearch', 'Bash', 'Read']
    const runs = [run('c1', extraction(3, 'tool_use_result', tools)), run('c2', extraction(2, 'tool_use_result', tools)), run('c3', extraction(0, 'tool_use_result', tools))]
    const r = decideSpikeStatus({ cliFound: true, cliVersion: '2.0.0', runs })
    expect(r.status).toBe('FAIL')
    expect(r.reason).toContain('The CLI exposed tools beyond WebSearch: Bash, Read')
  })

  it('fail when initTools is null', () => {
    const runs = [run('c1', extraction(3, 'tool_use_result', null)), run('c2', extraction(2, 'tool_use_result', null)), run('c3', extraction(0, 'tool_use_result', null))]
    expect(decideSpikeStatus({ cliFound: true, cliVersion: '2.0.0', runs }).status).toBe('FAIL')
  })

  it('fail when shapes differ across runs', () => {
    const runs = [run('c1', extraction(3, 'tool_use_result')), run('c2', extraction(2, 'tool_result_links')), run('c3', extraction(0))]
    const r = decideSpikeStatus({ cliFound: true, cliVersion: '2.0.0', runs })
    expect(r.status).toBe('FAIL')
    expect(r.reason).toContain('shape')
  })

  it('excerpts do not change status (absent still PASS)', () => {
    const r = decideSpikeStatus({ cliFound: true, cliVersion: '2.0.0', runs: goodRuns() })
    expect(r.status).toBe('PASS')
  })
})

function result(over: Partial<SpikeResult> = {}): SpikeResult {
  return {
    status: 'PASS',
    reason: 'ok',
    recordedAt: '2026-12-16T00:00:00Z',
    cliVersion: '2.0.0',
    cliResolvedAs: 'exe',
    command: ['claude', '-p', '--tools', 'WebSearch'],
    neededAllowedTools: true,
    initTools: ['WebSearch'],
    resultShape: 'tool_use_result',
    excerpts: 'absent',
    excerptFields: [],
    modelSummaryPresent: false,
    publishedField: null,
    claims: [{ id: 'c1', exitCode: 0, timedOut: false, durationMs: 1234, resultCount: 3, fixture: 'f/c1.jsonl' }],
    ...over
  }
}

describe('renderSpikeReport', () => {
  it('says STOP on fail and never mentions Brave', () => {
    const md = renderSpikeReport(result({ status: 'FAIL', reason: 'Only 1 of 3 claims returned titles and URLs in raw tool results' }))
    expect(md).toContain('THE BUILD SEQUENCE STOPS HERE')
    expect(md).toContain('Do not start the Search adapter plan. Report this file to the user.')
    expect(md).not.toContain('Brave')
  })

  it('says STOP on blocked', () => {
    expect(renderSpikeReport(result({ status: 'BLOCKED' }))).toContain('THE BUILD SEQUENCE STOPS HERE')
  })

  it('pass report holds the required facts', () => {
    const md = renderSpikeReport(result({ publishedField: 'page_age' }))
    expect(md).toContain('PASS')
    expect(md).toContain('2.0.0')
    expect(md).toContain('claude -p --tools WebSearch')
    expect(md).toContain('| c1 | 0 | 1234 | 3 | none | f/c1.jsonl |')
    expect(md).toContain('tool_use_result')
    expect(md).toContain('Any prose next to the links is model text and is never used as an excerpt.')
    expect(md).toContain('page_age')
    expect(md).toContain('Search adapter plan may start')
    expect(md).not.toContain('THE BUILD SEQUENCE STOPS HERE')
  })
})
