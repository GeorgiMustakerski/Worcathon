import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PINNED_CLI_VERSION } from '../../../src/engine/cli/pinned-version'
import { parseModelJson } from '../../../src/engine/model/parse-json-output'
import { JudgeOutputSchema, TriageOutputSchema } from '../../../src/engine/model/schemas'
import { ModelError } from '../../../src/engine/model/types'
import { parseWebSearchStream } from '../../../src/engine/search/parse-websearch-stream'

const root = join(__dirname, '..', '..', '..')
const modelDir = join(root, 'fixtures', 'claude-cli', PINNED_CLI_VERSION, 'model')
const searchDir = join(root, 'fixtures', 'claude-cli', PINNED_CLI_VERSION, 'websearch')
const samplesDir = join(root, 'tests', 'samples', 'model')
const recorded = existsSync(modelDir)
const files = recorded ? readdirSync(modelDir) : []
const read = (p: string): unknown => JSON.parse(readFileSync(p, 'utf8'))
const triageFiles = files.filter((f) => f.startsWith('triage-') && f.endsWith('.json'))
const judgeFiles = files.filter((f) => f.startsWith('judge-') && f.endsWith('.json'))

describe('recorded model fixtures', () => {
  it.skipIf(!existsSync(join(modelDir, 'tools-off-init.json')))('tools-off init shows an empty tool list', () => {
    const init = read(join(modelDir, 'tools-off-init.json')) as { tools?: unknown }
    expect(init.tools).toEqual([])
  })

  it.skipIf(triageFiles.length === 0)('every recorded triage file parses and passes its schema', () => {
    for (const f of triageFiles) {
      expect(TriageOutputSchema.safeParse(parseModelJson([read(join(modelDir, f))])).success, f).toBe(true)
    }
  })

  it.skipIf(judgeFiles.length === 0)('every recorded judge file parses and passes its schema', () => {
    for (const f of judgeFiles) {
      expect(JudgeOutputSchema.safeParse(parseModelJson([read(join(modelDir, f))])).success, f).toBe(true)
    }
  })

  it.skipIf(judgeFiles.length === 0)('recorded judge URLs vs the websearch fixture (informative only)', () => {
    for (const f of judgeFiles) {
      const sf = join(searchDir, f.replace(/^judge-/, '').replace(/\.json$/, '.ndjson'))
      if (!existsSync(sf)) continue
      const events = readFileSync(sf, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l) as unknown)
      const known = new Set(parseWebSearchStream(events).results.map((r) => r.url))
      const out = JudgeOutputSchema.parse(parseModelJson([read(join(modelDir, f))]))
      const unknown = out.assessments.filter((a) => !known.has(a.url)).map((a) => a.url)
      if (unknown.length > 0) console.info(`${f}: URLs not in the websearch fixture: ${unknown.join(', ')}`)
    }
  })

  it.skipIf(!existsSync(join(modelDir, 'MANIFEST.md')))('manifest names the output field and schema form', () => {
    const m = readFileSync(join(modelDir, 'MANIFEST.md'), 'utf8')
    expect(m).toMatch(/structured_output|`result`/)
    expect(m).toMatch(/inline|file/)
  })
})

describe('synthetic samples', () => {
  const samples = readdirSync(samplesDir).filter((f) => f.endsWith('.json'))
  const load = (n: string): { synthetic?: unknown; structured_output?: unknown; result?: unknown } =>
    read(join(samplesDir, n)) as never

  it('all carry "synthetic": true', () => {
    expect(samples.length).toBe(6)
    for (const f of samples) expect(load(f).synthetic, f).toBe(true)
  })

  it('schema-invalid output fails the judge schema', () => {
    expect(JudgeOutputSchema.safeParse(parseModelJson([load('schema-invalid.json')])).success).toBe(false)
  })

  it('an extra label key is rejected', () => {
    expect(JudgeOutputSchema.safeParse(parseModelJson([load('extra-label.json')])).success).toBe(false)
  })

  it('unretrieved-url sample is schema-valid but cites an unknown URL', () => {
    const out = JudgeOutputSchema.parse(parseModelJson([load('unretrieved-url.json')]))
    expect(out.assessments[0]?.url).toBe('https://unretrieved.example/page')
  })

  it('null score with both sides and score 5 with one side are schema-valid (the orchestrator handles them)', () => {
    expect(JudgeOutputSchema.parse(parseModelJson([load('null-score-both-sides.json')])).score).toBeNull()
    const five = JudgeOutputSchema.parse(parseModelJson([load('score5-one-side.json')]))
    expect(five.score).toBe(5)
    expect(new Set(five.assessments.map((a) => a.stance)).size).toBe(1)
  })

  it('a fenced json result wrapper is unwrapped', () => {
    expect(TriageOutputSchema.parse(parseModelJson([load('fenced-result.json')]))).toEqual({
      verifiable: true,
      reason: 'verifiable'
    })
    expect(() => parseModelJson([{}])).toThrow(ModelError)
  })
})
