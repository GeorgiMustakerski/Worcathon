import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetClaudeCliCache, resolveClaudeCli } from '../../../src/engine/cli/resolve'

const runtime = { command: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } }

beforeEach(() => resetClaudeCliCache())
afterEach(() => resetClaudeCliCache())

describe('resolveClaudeCli', () => {
  it('exe hit spawns directly', async () => {
    const loc = await resolveClaudeCli({ runtime, whereOutput: 'C:\\x\\claude.exe\r\nC:\\x\\claude.cmd\r\n' })
    expect(loc).toEqual({ kind: 'exe', command: 'C:\\x\\claude.exe', prefixArgs: [], extraEnv: {} })
  })

  it('cmd shim resolves to node + entry', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'resolve-test-'))
    try {
      const entryDir = join(dir, 'node_modules', '@anthropic-ai', 'claude-code')
      mkdirSync(entryDir, { recursive: true })
      const entry = join(entryDir, 'cli.js')
      writeFileSync(entry, '')
      const cmd = join(dir, 'claude.cmd')
      writeFileSync(
        cmd,
        '@ECHO off\r\n"%dp0%\\node.exe"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n'
      )
      const loc = await resolveClaudeCli({ runtime, whereOutput: cmd })
      expect(loc?.kind).toBe('npm-cmd-shim')
      expect(loc?.command).toBe(runtime.command)
      expect(loc?.prefixArgs[0]).toBe(entry)
      expect(loc?.extraEnv).toBe(runtime.env)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('returns null when not found', async () => {
    expect(await resolveClaudeCli({ runtime, whereOutput: '' })).toBeNull()
  })

  it('cache and reset', async () => {
    const first = await resolveClaudeCli({ runtime, whereOutput: 'C:\\a\\claude.exe' })
    const second = await resolveClaudeCli({ runtime, whereOutput: 'C:\\b\\claude.exe' })
    expect(second).toBe(first)
    resetClaudeCliCache()
    const third = await resolveClaudeCli({ runtime, whereOutput: 'C:\\b\\claude.exe' })
    expect(third?.command).toBe('C:\\b\\claude.exe')
  })
})
