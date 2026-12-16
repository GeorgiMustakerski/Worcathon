import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractRawSearchResults } from '../../../scripts/spike/extract';
import { SPIKE_RESULT_SHAPE, parseWebSearchStream } from '../../../src/engine/search/parse-websearch-stream';
import { parseStreamJsonLines } from '../../../src/engine/cli/stream-json';
import { normalizeResultUrl } from '../../../src/engine/search/url';

const root = process.cwd();
const version = JSON.parse(readFileSync(join(root, 'fixtures/claude-cli/cli-version.json'), 'utf8')).version as string;
const dir = join(root, 'fixtures/claude-cli', version, 'websearch');
const spike = JSON.parse(readFileSync(join(root, 'spike/spike-result.json'), 'utf8'));

describe('websearch fixtures agree with the spike', () => {
  it('fixture folder exists and shape matches spike', () => {
    expect(existsSync(dir)).toBe(true);
    expect(SPIKE_RESULT_SHAPE).toBe(spike.resultShape);
  });

  for (const claim of spike.claims as Array<{ id: string; resultCount: number }>) {
    it(`parser agrees on ${claim.id}`, () => {
      const file = readdirSync(dir).find((f) => f === `${claim.id}.ndjson`);
      expect(file).toBeDefined();
      const text = readFileSync(join(dir, file as string), 'utf8');
      const parsed = parseWebSearchStream(parseStreamJsonLines(text).events);
      const ref = extractRawSearchResults(text.split('\n').filter((l) => l.trim() !== ''));

      expect(parsed.results.map((r) => [r.normalizedUrl, r.title])).toEqual(
        ref.results.map((r) => [normalizeResultUrl(r.url), r.title.trim()])
      );
      expect(parsed.results.length).toBe(claim.resultCount);
      expect(parsed.shapesSeen).toContain(spike.resultShape);

      const withExcerpt = parsed.results.filter((r) => r.excerpt !== null).length;
      const share = withExcerpt === 0 ? 'absent' : withExcerpt === parsed.results.length ? 'present' : 'partial';
      if (spike.excerpts === 'absent') expect(share).toBe('absent');
      else if (spike.excerpts === 'present') expect(share).not.toBe('absent');
      else expect(share).toBe('partial');

      const raw = text.replace(/\\\//g, '/');
      for (const r of parsed.results) expect(raw).toContain(r.url);
    });
  }
});
