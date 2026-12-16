import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../..')

const PATTERNS: Array<[string, RegExp]> = [
  ['personal path', /C:[\\/]{1,2}Users[\\/]{1,2}(?!<USER>)[^\\/\s"'<]+/i],
  ['email address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/],
  ['api key prefix', /sk-ant-/],
  ['secret key name', /"(?:apiKey|authorization)"\s*:/i]
]

function findLeaks(text: string): string[] {
  return PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name)
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

describe('committed spike data is scrubbed', () => {
  it('detector flags bad samples and accepts clean ones', () => {
    expect(findLeaks('C:\\Users\\alice\\proj')).toContain('personal path')
    expect(findLeaks('C:\\\\Users\\\\alice\\\\proj')).toContain('personal path')
    expect(findLeaks('C:/Users/bob/x')).toContain('personal path')
    expect(findLeaks('mail me at a.b@example.com')).toContain('email address')
    expect(findLeaks('sk-ant-abc')).toContain('api key prefix')
    expect(findLeaks('{"apiKey":"x"}')).toContain('secret key name')
    expect(findLeaks('{"Authorization":"x"}')).toContain('secret key name')
    expect(findLeaks('C:\\Users\\<USER>\\proj and C:/Users/<USER>/x')).toEqual([])
  })

  it('no file under fixtures/ or spike/ holds personal data', () => {
    const files = [...walk(join(ROOT, 'fixtures')), ...walk(join(ROOT, 'spike'))]
    expect(files.some((f) => f.endsWith('.ndjson')), 'no .ndjson fixture was scanned').toBe(true)
    for (const file of files) {
      expect(findLeaks(readFileSync(file, 'utf8')), file).toEqual([])
    }
  })
})
