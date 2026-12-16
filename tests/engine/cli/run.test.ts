import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ClaudeCliLocation } from '../../../src/engine/cli/resolve'
import { runClaudeCli } from '../../../src/engine/cli/run'

const fake = resolve(__dirname, '../../helpers/fake-claude.mjs')
const loc: ClaudeCliLocation = {
  kind: 'npm-cmd-shim',
  command: process.execPath,
  prefixArgs: [fake],
  extraEnv: { CHECKFY_TEST_EXTRA: 'yes' }
}
let work: string
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'run-test-'))
})
afterAll(() => rmSync(work, { recursive: true, force: true }))

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('runClaudeCli', () => {
  it('sends the prompt on stdin and never in argv', async () => {
    const stdinOut = join(work, 'stdin.txt')
    const argvOut = join(work, 'argv.json')
    const secret = 'CLAIM-SECRET-123'
    await runClaudeCli(loc, ['echo-stdin-to', stdinOut], secret, { timeoutMs: 10000 })
    await runClaudeCli(loc, ['dump-argv-to', argvOut], secret, { timeoutMs: 10000 })
    expect(readFileSync(stdinOut, 'utf8')).toBe(secret)
    expect(readFileSync(argvOut, 'utf8')).not.toContain(secret)
  })

  it('parses replayed events', async () => {
    const f = join(work, 'ev.ndjson')
    writeFileSync(f, '{"a":1}\r\nbad\r\n{"b":2}\r\n')
    const r = await runClaudeCli(loc, ['replay', f], '', { timeoutMs: 10000 })
    expect(r.exitCode).toBe(0)
    expect(r.events).toEqual([{ a: 1 }, { b: 2 }])
    expect(r.parseErrors).toBe(1)
  })

  it('captures exit code and stderr diagnostics', async () => {
    const r = await runClaudeCli(loc, ['fail', '3', 'boom'], '', { timeoutMs: 10000 })
    expect(r.exitCode).toBe(3)
    expect(r.diagnostics).toBe('boom')
  })

  it('strips API key vars but keeps extraEnv', async () => {
    const out = join(work, 'env.json')
    process.env.ANTHROPIC_API_KEY = 'k'
    process.env.ANTHROPIC_AUTH_TOKEN = 't'
    try {
      await runClaudeCli(loc, ['dump-env-to', out], '', { timeoutMs: 10000 })
    } finally {
      delete process.env.ANTHROPIC_API_KEY
      delete process.env.ANTHROPIC_AUTH_TOKEN
    }
    const { env } = JSON.parse(readFileSync(out, 'utf8'))
    expect(env.ANTHROPIC_API_KEY).toBeUndefined()
    expect(env.ANTHROPIC_AUTH_TOKEN).toBeUndefined()
    expect(env.CHECKFY_TEST_EXTRA).toBe('yes')
  })

  it('runs in an empty temp folder that is gone afterwards', async () => {
    const out = join(work, 'cwd.json')
    await runClaudeCli(loc, ['dump-env-to', out], '', { timeoutMs: 10000 })
    const { cwd } = JSON.parse(readFileSync(out, 'utf8'))
    expect(cwd.startsWith(tmpdir())).toBe(true)
    expect(cwd).toContain('checkfy-cli-')
    expect(existsSync(cwd)).toBe(false)
  })

  it('timeout kills the child', async () => {
    const out = join(work, 'pid.json')
    const t0 = Date.now()
    const r = await runClaudeCli(loc, ['sleep', '5000', out], '', { timeoutMs: 300 })
    expect(r.timedOut).toBe(true)
    expect(Date.now() - t0).toBeLessThan(3000)
    expect(alive(Number(readFileSync(out, 'utf8')))).toBe(false)
  })

  it('abort kills the child', async () => {
    const ac = new AbortController()
    setTimeout(() => ac.abort(), 200)
    const t0 = Date.now()
    const r = await runClaudeCli(loc, ['sleep', '5000'], '', { timeoutMs: 10000, signal: ac.signal })
    expect(r.aborted).toBe(true)
    expect(r.timedOut).toBe(false)
    expect(Date.now() - t0).toBeLessThan(3000)
  })

  it('flags output over the cap', async () => {
    const r = await runClaudeCli(loc, ['flood', String(2 * 1024 * 1024)], '', {
      timeoutMs: 10000,
      maxStdoutBytes: 100 * 1024
    })
    expect(r.outputTooLarge).toBe(true)
  })

  it('ENOENT is a spawnError, not a throw', async () => {
    const r = await runClaudeCli(
      { kind: 'exe', command: join(work, 'nope.exe'), prefixArgs: [], extraEnv: {} },
      [],
      '',
      { timeoutMs: 5000 }
    )
    expect(r.spawnError?.code).toBe('ENOENT')
  })
})
