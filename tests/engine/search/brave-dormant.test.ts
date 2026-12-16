import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '../../../src');
const BRAVE_DIR = join(SRC, 'engine', 'search', 'brave');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('Brave adapter stays dormant', () => {
  it('no file outside the brave dir imports a /brave/ path', () => {
    const offenders = walk(SRC)
      .filter((f) => /\.(ts|tsx|mjs|js)$/.test(f) && !f.startsWith(BRAVE_DIR + sep))
      .filter((f) => /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"][^'"]*\/brave\//i.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  for (const rel of [['engine', 'index.ts'], ['engine', 'search', 'index.ts']]) {
    const file = join(SRC, ...rel);
    it.skipIf(!existsSync(file))(`${rel.join('/')} does not export Brave`, () => {
      expect(readFileSync(file, 'utf8')).not.toMatch(/brave/i);
    });
  }

  it('createSearchAdapter yields claude-cli', async () => {
    const { createSearchAdapter } = await import('../../../src/engine/search');
    expect(createSearchAdapter({ runtime: { command: process.execPath, env: {} } }).id).toBe('claude-cli');
  });
});
