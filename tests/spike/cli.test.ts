import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { SPIKE_ARGS, parseNpmCmdShim, resolveClaudeCli } from '../../scripts/spike/cli'
import { SPIKE_CLAIMS } from '../../scripts/spike/claims'

const dir = mkdtempSync(join(tmpdir(), 'checkfy-cli-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const SHIM = String.raw`@ECHO off
SETLOCAL
SET dp0=%~dp0
IF EXIST "%dp0%\node.exe" (
  SET "_prog=%dp0%\node.exe"
) ELSE (
  SET "_prog=node"
)
endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\node_modules\@anthropic-ai\claude-code\cli.js" %*
`

const EXE_SHIM = String.raw`@ECHO off
GOTO start
:find_dp0
SET dp0=%~dp0
EXIT /b
:start
SETLOCAL
CALL :find_dp0
endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%dp0%\node_modules\@anthropic-ai\claude-code\bin\claude.exe"   %*
`

describe('spike cli', () => {
  it('SPIKE_ARGS carries only WebSearch', () => {
    expect(SPIKE_ARGS).toContain('--tools')
    expect(SPIKE_ARGS).toContain('WebSearch')
    expect(SPIKE_ARGS).toContain('stream-json')
    expect(SPIKE_ARGS).toContain('--verbose')
    expect(SPIKE_ARGS).not.toContain('--dangerously-skip-permissions')
  })

  it('shim parsing finds the JS entry', async () => {
    const entry = join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js')
    mkdirSync(join(dir, 'node_modules', '@anthropic-ai', 'claude-code'), { recursive: true })
    writeFileSync(entry, '')
    const shim = join(dir, 'claude.cmd')
    writeFileSync(shim, SHIM)
    expect(parseNpmCmdShim(SHIM, dir)).toBe(entry)
    const cli = await resolveClaudeCli({ whereOutput: `${shim}\r\n` })
    expect(cli).toEqual({ kind: 'npm-cmd-shim', command: process.execPath, prefixArgs: [entry] })
  })

  it('resolves exe directly and null when absent', async () => {
    const exe = 'C:\\x\\claude.exe'
    expect(await resolveClaudeCli({ whereOutput: `${exe}\r\n` })).toEqual({
      kind: 'exe', command: exe, prefixArgs: []
    })
    expect(await resolveClaudeCli({ whereOutput: '' })).toBeNull()
  })

  it('resolves a modern shim that targets a native exe', async () => {
    const bin = join(dir, 'exe', 'node_modules', '@anthropic-ai', 'claude-code', 'bin')
    mkdirSync(bin, { recursive: true })
    const exe = join(bin, 'claude.exe')
    writeFileSync(exe, '')
    const shimDir = join(dir, 'exe')
    writeFileSync(join(shimDir, 'claude.cmd'), EXE_SHIM)
    const where = `${join(shimDir, 'claude')}
${join(shimDir, 'claude.cmd')}
`
    expect(await resolveClaudeCli({ whereOutput: where })).toEqual({ kind: 'exe', command: exe, prefixArgs: [] })
  })

  it('returns null for an unspawnable extensionless shim', async () => {
    expect(await resolveClaudeCli({ whereOutput: 'C:\\nope\\npm\\claude\r\n' })).toBeNull()
  })

  it('has three claims', () => {
    expect(SPIKE_CLAIMS.map((c) => c.id)).toEqual([
      'water-boils-100c', 'great-wall-visible-from-space', 'eiffel-tower-height'
    ])
  })
})
