import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classifyCliFailure } from '../../../src/engine/cli/classify'
import type { CliRunResult } from '../../../src/engine/cli/run'
import { parseStreamJsonLines } from '../../../src/engine/cli/stream-json'

const root = join(__dirname, '..', '..', '..')
const version = (
  JSON.parse(readFileSync(join(root, 'fixtures', 'claude-cli', 'cli-version.json'), 'utf8')) as {
    version: string
  }
).version
const recordedDir = join(root, 'fixtures', 'claude-cli', version, 'errors')
const samplesDir = join(root, 'tests', 'samples', 'cli-errors')

interface ErrorFile {
  case: string
  exitCode: number | null
  timedOut: boolean
  stdoutLines: string[]
  stderr: string
}

function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => join(dir, f))
}

function toRun(f: ErrorFile): CliRunResult {
  const parsed = parseStreamJsonLines(f.stdoutLines.join('\n'))
  return {
    exitCode: f.exitCode,
    spawnError: null,
    timedOut: f.timedOut,
    aborted: false,
    outputTooLarge: false,
    events: parsed.events,
    parseErrors: parsed.parseErrors,
    diagnostics: f.stderr,
    durationMs: 1
  }
}

const files = [...jsonFiles(recordedDir), ...jsonFiles(samplesDir)]

describe('classifyCliFailure on recorded and sample errors', () => {
  it('has at least one file', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  for (const file of files) {
    it(`classifies ${file.slice(root.length + 1)}`, () => {
      const f = JSON.parse(readFileSync(file, 'utf8')) as ErrorFile
      expect(classifyCliFailure(toRun(f))).toBe(f.case)
    })
  }

  it('manifest lists every case', () => {
    const manifest = readFileSync(join(recordedDir, 'MANIFEST.md'), 'utf8')
    for (const c of ['signed-out', 'offline', 'timeout', 'limit']) {
      const line = manifest.split('\n').find((l) => l.includes(c))
      expect(line, c).toBeDefined()
      expect(line).toMatch(/recorded|synthetic sample/)
    }
  })
})
