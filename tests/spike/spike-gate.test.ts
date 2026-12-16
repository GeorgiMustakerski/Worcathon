import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { extractRawSearchResults } from '../../scripts/spike/extract'
import type { SpikeResult } from '../../scripts/spike/report'

const ROOT = resolve(__dirname, '../..')
const RESULT_PATH = resolve(ROOT, 'spike/spike-result.json')
const VERSION_PATH = resolve(ROOT, 'fixtures/claude-cli/cli-version.json')

function loadResult(): SpikeResult {
  if (!existsSync(RESULT_PATH)) {
    throw new Error('spike/spike-result.json is missing. Run `npm run spike:live` first.')
  }
  return JSON.parse(readFileSync(RESULT_PATH, 'utf8')) as SpikeResult
}

function readLines(path: string): string[] {
  return readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
}

function fixturePath(fixture: string): string {
  return resolve(ROOT, fixture)
}

describe('spike gate', () => {
  it('spike passed', () => {
    const result = loadResult()
    expect(
      result.status,
      `${result.reason}. Build sequence stopped: see spike/SPIKE-REPORT.md`
    ).toBe('PASS')
  })

  it('fixtures reproduce the report', () => {
    const result = loadResult()
    expect(result.claims.length).toBeGreaterThan(0)
    for (const claim of result.claims) {
      const path = fixturePath(claim.fixture)
      expect(existsSync(path), `fixture missing: ${claim.fixture}`).toBe(true)
      const ex = extractRawSearchResults(readLines(path))
      expect(ex.results.length, `${claim.id} resultCount`).toBe(claim.resultCount)
      if (ex.results.length > 0) {
        expect(ex.results[0]!.shape, `${claim.id} shape`).toBe(result.resultShape)
        expect(new Set(ex.results.map((r) => r.shape)).size).toBe(1)
      }
    }
  })

  it('version pinned', () => {
    const result = loadResult()
    expect(existsSync(VERSION_PATH), 'fixtures/claude-cli/cli-version.json is missing').toBe(true)
    const pinned = JSON.parse(readFileSync(VERSION_PATH, 'utf8')) as { version: string }
    expect(pinned.version).toBe(result.cliVersion)
    for (const claim of result.claims) {
      // <version>/websearch/<id>.ndjson
      const folder = basename(dirname(dirname(fixturePath(claim.fixture))))
      expect(folder, `${claim.id} fixture folder`).toBe(pinned.version)
    }
  })

  it('excerpt record is consistent', () => {
    const result = loadResult()
    const results = result.claims.flatMap((c) => extractRawSearchResults(readLines(fixturePath(c.fixture))).results)
    const withExcerpt = results.filter((r) => r.excerpt !== null).length
    const actual = withExcerpt === 0 ? 'absent' : withExcerpt === results.length ? 'present' : 'partial'
    expect(result.excerpts).toBe(actual)
  })
})
