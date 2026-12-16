import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ClaudeCliLocation } from '../../../src/engine/cli/resolve'
import { ClaudeCliModelAdapter } from '../../../src/engine/model/claude-cli-model-adapter'
import { ModelError, type JudgeSource } from '../../../src/engine/model/types'

const fake = resolve(__dirname, '../../helpers/fake-claude.mjs')
const runtime = { command: process.execPath, env: {} }
const CLAIM = 'CLAIM-SECRET-XYZ'
const sources: JudgeSource[] = [
  { url: 'https://a.example/x', title: 'TITLE-SECRET-ABC', publisher: 'P', publishedAt: null, excerpt: '' }
]
const goodJudge = {
  verifiable: true,
  assessments: [{ url: 'https://a.example/x', stance: 'supports', strength: 'strong' }],
  score: 8,
  explanation: 'Supported.',
  limitations: []
}

let work: string
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'model-adapter-'))
})
afterAll(() => rmSync(work, { recursive: true, force: true }))

function adapterWith(fakeArgs: string[], extra: Partial<ConstructorParameters<typeof ClaudeCliModelAdapter>[0]> = {}) {
  const loc: ClaudeCliLocation = { kind: 'npm-cmd-shim', command: process.execPath, prefixArgs: [fake, ...fakeArgs], extraEnv: {} }
  // the fake takes its mode from its first args; the adapter's own argv is appended after and ignored
  return new ClaudeCliModelAdapter({ runtime, resolve: async () => loc, ...extra })
}

function replayFile(name: string, event: unknown): string {
  const f = join(work, name)
  writeFileSync(f, JSON.stringify(event))
  return f
}

async function kindOf(p: Promise<unknown>): Promise<ModelError> {
  try {
    await p
  } catch (e) {
    return e as ModelError
  }
  throw new Error('did not reject')
}

describe('ClaudeCliModelAdapter', () => {
  it('judge returns replayed structured output', async () => {
    const f = replayFile('good.json', { type: 'result', structured_output: goodJudge })
    expect(await adapterWith(['replay', f]).judge(CLAIM, sources)).toEqual(goodJudge)
  })

  it('triage parses JSON from result', async () => {
    const f = replayFile('triage.json', { type: 'result', result: '{"verifiable":true,"reason":"verifiable"}' })
    expect(await adapterWith(['replay', f]).triage(CLAIM)).toEqual({ verifiable: true, reason: 'verifiable' })
  })

  it('sends the prompt on stdin', async () => {
    const out = join(work, 'stdin.txt')
    await kindOf(adapterWith(['echo-stdin-to', out]).judge(CLAIM, sources))
    const text = readFileSync(out, 'utf8')
    expect(text).toContain(CLAIM)
    expect(text).toContain('TITLE-SECRET-ABC')
  })

  it('runs with tools off and no claim in argv', async () => {
    const out = join(work, 'argv.json')
    const calls: string[][] = []
    const a = adapterWith(['dump-argv-to', out], {
      run: async (loc, args, stdin, o) => {
        calls.push([...args])
        const { runClaudeCli } = await import('../../../src/engine/cli/run')
        return runClaudeCli(loc, ['dump-argv-to', out], stdin, o)
      }
    })
    await kindOf(a.judge(CLAIM, sources))
    const args = calls[0]!
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).toContain('--json-schema')
    expect(args.join(' ')).not.toContain(CLAIM)
    expect(readFileSync(out, 'utf8')).not.toContain(CLAIM)
  })

  it('rejects bad output and an extra label key as schema-invalid', async () => {
    const bad = replayFile('bad.json', { type: 'result', result: 'not json' })
    expect((await kindOf(adapterWith(['replay', bad]).judge(CLAIM, sources))).kind).toBe('schema-invalid')
    const label = replayFile('label.json', { type: 'result', structured_output: { ...goodJudge, label: 'True' } })
    expect((await kindOf(adapterWith(['replay', label]).judge(CLAIM, sources))).kind).toBe('schema-invalid')
  })

  it('passes classifier kinds through', async () => {
    const cases: Array<[string, string]> = [
      ['signed-out', 'Not logged in. Please run /login'],
      ['limit', 'Usage limit reached'],
      ['offline', 'getaddrinfo ENOTFOUND api.anthropic.com']
    ]
    for (const [kind, stderr] of cases) {
      const e = await kindOf(adapterWith(['fail', '1', stderr]).judge(CLAIM, sources))
      expect(e.kind).toBe(kind)
      expect(e.exitCode).toBe(1)
      expect(e.message).not.toContain(CLAIM)
      expect(e.message).not.toContain('TITLE-SECRET-ABC')
    }
    const t = await kindOf(adapterWith(['sleep', '5000']).judge(CLAIM, sources, { timeoutMs: 300 }))
    expect(t.kind).toBe('timeout')
  })

  it('reports cli-missing when the resolver finds nothing', async () => {
    const a = new ClaudeCliModelAdapter({ runtime, resolve: async () => null })
    expect((await kindOf(a.triage(CLAIM))).kind).toBe('cli-missing')
  })

  it('reports cancelled when aborted before and during the run', async () => {
    const pre = new AbortController()
    pre.abort()
    expect((await kindOf(adapterWith(['sleep', '5000']).triage(CLAIM, { signal: pre.signal }))).kind).toBe('cancelled')
    const ac = new AbortController()
    const p = kindOf(adapterWith(['sleep', '5000']).triage(CLAIM, { signal: ac.signal }))
    setTimeout(() => ac.abort(), 300)
    expect((await p).kind).toBe('cancelled')
  })
})
