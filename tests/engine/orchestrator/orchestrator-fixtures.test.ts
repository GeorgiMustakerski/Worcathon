import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PINNED_CLI_VERSION } from '../../../src/engine/cli/pinned-version'
import type { ClaudeCliLocation } from '../../../src/engine/cli/resolve'
import { runClaudeCli } from '../../../src/engine/cli/run'
import { mapScoreToBand } from '../../../src/engine/contract/bands'
import { VerificationResultSchema } from '../../../src/engine/contract/schemas'
import { ClaudeCliModelAdapter } from '../../../src/engine/model'
import { createOrchestrator } from '../../../src/engine/orchestrator'
import { ClaudeCliSearchAdapter, normalizeResultUrl } from '../../../src/engine/search'
import { parseWebSearchStream } from '../../../src/engine/search/parse-websearch-stream'
import { parseStreamJsonLines } from '../../../src/engine/cli/stream-json'

const root = resolve(__dirname, '../../..')
const fake = resolve(root, 'tests/helpers/fake-claude.mjs')
const searchDir = join(root, 'fixtures/claude-cli', PINNED_CLI_VERSION, 'websearch')
const modelDir = join(root, 'fixtures/claude-cli', PINNED_CLI_VERSION, 'model')
const samples = join(root, 'tests/samples/model')
const loc: ClaudeCliLocation = { kind: 'npm-cmd-shim', command: process.execPath, prefixArgs: [fake], extraEnv: {} }
const runtime = { command: process.execPath, env: {} }
const work = mkdtempSync(join(tmpdir(), 'orch-fixtures-'))

type Run = typeof runClaudeCli
const replay = (path: string): Run => (l, _a, stdin, o) => runClaudeCli(l, ['replay', path], stdin, o)
const resolveLoc = (async () => loc) as never

/** Model fixtures are single JSON objects; the fake CLI replays stream-json lines. */
const asLine = (path: string): string => {
  const out = join(work, `${Math.random().toString(36).slice(2)}.ndjson`)
  writeFileSync(out, JSON.stringify(JSON.parse(readFileSync(path, 'utf8'))) + '\n')
  return out
}

function build(name: string, judgePath: string, triagePath?: string) {
  const search = new ClaudeCliSearchAdapter({ runtime, run: replay(join(searchDir, `${name}.ndjson`)), resolve: resolveLoc, timeoutMs: 20000 })
  const triageFile = triagePath ?? join(modelDir, `triage-${name}.json`)
  const model = new ClaudeCliModelAdapter({
    runtime,
    resolve: resolveLoc,
    run: ((l, args, stdin, o) =>
      runClaudeCli(l, ['replay', asLine(JSON.stringify(args).includes('verifiable') && !JSON.stringify(args).includes('assessments') ? triageFile : judgePath)], stdin, o)) as Run
  })
  return createOrchestrator({ search, model })
}

const names = ['eiffel-tower-height', 'great-wall-visible-from-space', 'water-boils-100c']
const have = (n: string): boolean =>
  existsSync(join(searchDir, `${n}.ndjson`)) && existsSync(join(modelDir, `judge-${n}.json`)) && existsSync(join(modelDir, `triage-${n}.json`))

describe('orchestrator over recorded fixtures', () => {
  for (const n of names) {
    it.skipIf(!have(n))(`${n}: valid result grounded in the fixture`, async () => {
      const out = await build(n, join(modelDir, `judge-${n}.json`)).check({ claim: `Claim about ${n}` })
      expect(out.ok).toBe(true)
      if (!out.ok) return
      const events = parseStreamJsonLines(readFileSync(join(searchDir, `${n}.ndjson`), 'utf8')).events
      const retrieved = parseWebSearchStream(events).results
      const known = new Set(retrieved.map((r) => r.normalizedUrl))
      const excerpts = new Set(retrieved.map((r) => r.excerpt).filter((e): e is string => e !== null))
      expect(VerificationResultSchema.safeParse(out.result).success).toBe(true)
      expect(out.result.label).toBe(mapScoreToBand(out.result.score))
      for (const e of [...out.result.supporting, ...out.result.contradicting]) {
        expect(known.has(normalizeResultUrl(e.url))).toBe(true)
        if (e.excerpt !== '') expect(excerpts.has(e.excerpt)).toBe(true)
      }
    })
  }

  it.skipIf(!have('eiffel-tower-height') || !existsSync(join(samples, 'unretrieved-url.json')))(
    'a judge sample citing an unretrieved URL loses it and adds the limitation',
    async () => {
      const n = 'eiffel-tower-height'
      const out = await build(n, join(samples, 'unretrieved-url.json')).check({ claim: 'Eiffel tower' })
      expect(out.ok).toBe(true)
      if (!out.ok) return
      expect(JSON.stringify(out.result)).not.toContain('unretrieved.example')
      expect(out.result.limitations.some((l) => /removed/.test(l))).toBe(true)
      expect(out.meta.droppedCitations).toBe(1)
    }
  )
})
