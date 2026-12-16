import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SearchError, type SearchErrorKind } from '../../../src/engine/cli/errors'
import type { ClaudeCliLocation } from '../../../src/engine/cli/resolve'
import { runClaudeCli, type CliRunResult } from '../../../src/engine/cli/run'
import { PINNED_CLI_VERSION } from '../../../src/engine/cli/pinned-version'
import { ClaudeCliSearchAdapter, createSearchAdapter } from '../../../src/engine/search/claude-cli-search-adapter'
import { parseWebSearchStream } from '../../../src/engine/search/parse-websearch-stream'
import { parseStreamJsonLines } from '../../../src/engine/cli/stream-json'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = resolve(__dirname, '../../..')
const fake = resolve(root, 'tests/helpers/fake-claude.mjs')
const fixture = (n: string): string => resolve(root, 'fixtures/claude-cli/2.1.332/websearch', `${n}.ndjson`)
const loc: ClaudeCliLocation = { kind: 'npm-cmd-shim', command: process.execPath, prefixArgs: [fake], extraEnv: {} }
const runtime = { command: process.execPath, env: {} }
const work = mkdtempSync(join(tmpdir(), 'adapter-test-'))
const CLAIM = 'SECRET-CLAIM-TEXT about towers'

type Run = typeof runClaudeCli
const replayRun = (path: string): Run => (l, _args, stdin, o) => runClaudeCli(l, ['replay', path], stdin, o)
const modeRun = (...args: string[]): Run => (l, _a, stdin, o) => runClaudeCli(l, args, stdin, o)
const fixedRun = (over: Partial<CliRunResult>): Run => async () => ({
  exitCode: 0, spawnError: null, timedOut: false, aborted: false, outputTooLarge: false,
  events: [], parseErrors: 0, diagnostics: '', durationMs: 1, ...over
})
const make = (run: Run, resolveFn: unknown = async () => loc): ClaudeCliSearchAdapter =>
  new ClaudeCliSearchAdapter({ runtime, run, resolve: resolveFn as never, timeoutMs: 20000 })
const evs = (...lines: object[]): unknown[] => parseStreamJsonLines(lines.map((l) => JSON.stringify(l)).join('\n')).events

const init = { type: 'system', subtype: 'init', tools: ['WebSearch'], claude_code_version: '2.1.332' }
const call = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'WebSearch', id: 't1', input: {} }] } }
const toolResult = (extra: object): object => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: 't1', ...extra }] }
})

async function kindOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p
  } catch (e) {
    return e
  }
  throw new Error('did not reject')
}

describe('ClaudeCliSearchAdapter', () => {
  it('returns parser results from a recorded fixture', async () => {
    const path = fixture('eiffel-tower-height')
    const out = await make(replayRun(path)).search({ claim: CLAIM })
    const expected = parseWebSearchStream(parseStreamJsonLines(readFileSync(path, 'utf8')).events)
    expect(out.results).toEqual(expected.results)
    expect(out.results.length).toBeGreaterThan(0)
    expect(out.provider).toBe('claude-cli')
    expect(out.searchesRun).toBe(expected.webSearchCalls)
    expect(out.cliVersionMatchesPinned).toBe(true)
  })

  it('createSearchAdapter returns the claude-cli adapter', () => {
    expect(createSearchAdapter({ runtime }).id).toBe('claude-cli')
  })

  it('accepts a recognisable empty result as zero results', async () => {
    const run = fixedRun({
      events: evs(init, call, toolResult({ content: [] }), { type: 'result', is_error: false })
    })
    const out = await make(run).search({ claim: CLAIM })
    expect(out.results).toEqual([])
  })

  it('rejects output-unparseable when there was no WebSearch call', async () => {
    const run = fixedRun({ events: evs(init, { type: 'result', is_error: false }) })
    expect(await kindOf(make(run).search({ claim: CLAIM }))).toMatchObject({ kind: 'output-unparseable' })
  })

  it('rejects output-unparseable for an unknown raw shape', async () => {
    const run = fixedRun({
      events: evs(init, call, toolResult({ content: 'weird opaque thing' }), { type: 'result', is_error: false })
    })
    expect(await kindOf(make(run).search({ claim: CLAIM }))).toMatchObject({ kind: 'output-unparseable' })
  })

  it('rejects output-unparseable when a drifted payload sits next to a really empty one', async () => {
    const run = fixedRun({
      events: evs(
        init,
        call,
        toolResult({ content: 'Sources: [{"title":"T","url":"https://example.com/a"}]' }),
        toolResult({ content: 'Links: []' }),
        { type: 'result', is_error: false }
      )
    })
    expect(await kindOf(make(run).search({ claim: CLAIM }))).toMatchObject({ kind: 'output-unparseable' })
  })

  it('still resolves empty when every payload is really empty', async () => {
    const run = fixedRun({
      events: evs(init, call, toolResult({ content: 'Links: []' }), toolResult({ content: [] }), { type: 'result', is_error: false })
    })
    expect((await make(run).search({ claim: CLAIM })).results).toEqual([])
  })

  it('rejects cli-failed when extra tools are present', async () => {
    const bad = { ...init, tools: ['WebSearch', 'Bash'] }
    const run = fixedRun({ events: evs(bad, call, toolResult({ content: [] })) })
    expect(await kindOf(make(run).search({ claim: CLAIM }))).toMatchObject({ kind: 'cli-failed' })
  })

  it('rejects cli-failed when every tool result errored', async () => {
    const run = fixedRun({ events: evs(init, call, toolResult({ is_error: true, content: 'boom' })) })
    expect(await kindOf(make(run).search({ claim: CLAIM }))).toMatchObject({ kind: 'cli-failed' })
  })

  it('rejects cli-missing when the resolver finds nothing', async () => {
    const e = await kindOf(make(replayRun(fixture('eiffel-tower-height')), async () => null).search({ claim: CLAIM }))
    expect(e).toBeInstanceOf(SearchError)
    expect(e).toMatchObject({ kind: 'cli-missing' })
  })

  const cases: Array<[SearchErrorKind, Partial<CliRunResult>]> = [
    ['signed-out', { exitCode: 1, diagnostics: 'Not logged in · Please run /login' }],
    ['limit', { exitCode: 1, diagnostics: 'Claude usage limit reached' }],
    ['offline', { exitCode: 1, diagnostics: 'getaddrinfo ENOTFOUND api.anthropic.com' }],
    ['timeout', { timedOut: true }]
  ]
  it.each(cases)('passes classifier kind %s through', async (kind, over) => {
    expect(await kindOf(make(fixedRun(over)).search({ claim: CLAIM }))).toMatchObject({ kind })
  })

  it('maps outputTooLarge to output-unparseable', async () => {
    expect(await kindOf(make(fixedRun({ outputTooLarge: true })).search({ claim: CLAIM }))).toMatchObject({
      kind: 'output-unparseable'
    })
  })

  it('cancels when the signal is already aborted', async () => {
    const ac = new AbortController()
    ac.abort()
    expect(await kindOf(make(replayRun(fixture('eiffel-tower-height'))).search({ claim: CLAIM }, { signal: ac.signal }))).toMatchObject({ kind: 'cancelled' })
  })

  it('cancels when aborted mid-run', async () => {
    const ac = new AbortController()
    const p = make(modeRun('sleep', '30000')).search({ claim: CLAIM }, { signal: ac.signal })
    setTimeout(() => ac.abort(), 500)
    expect(await kindOf(p)).toMatchObject({ kind: 'cancelled' })
  })

  it.each(['', '   ', 'x'.repeat(2001)])('throws TypeError for invalid claim length %#', async (claim) => {
    expect(await kindOf(make(fixedRun({})).search({ claim }))).toBeInstanceOf(TypeError)
  })

  it('reports a version mismatch without failing', async () => {
    const path = join(work, 'old.ndjson')
    writeFileSync(path, readFileSync(fixture('eiffel-tower-height'), 'utf8').replaceAll('"2.1.332"', '"0.0.1"'))
    const out = await make(replayRun(path)).search({ claim: CLAIM })
    expect(out.cliVersion).toBe('0.0.1')
    expect(out.cliVersionMatchesPinned).toBe(false)
    expect(PINNED_CLI_VERSION).not.toBe('0.0.1')
  })

  it('never puts the claim in an error', async () => {
    const e = (await kindOf(make(fixedRun({ exitCode: 1, diagnostics: CLAIM })).search({ claim: CLAIM }))) as Error
    expect(String(e)).not.toContain(CLAIM)
    expect(e.message).not.toContain(CLAIM)
    expect(JSON.stringify(e)).not.toContain(CLAIM)
  })
})
