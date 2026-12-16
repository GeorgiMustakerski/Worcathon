import { describe, expect, it } from 'vitest';
import { BraveSearchAdapter } from '../../../src/engine/search/brave/brave-search-adapter';
import { SearchError } from '../../../src/engine/cli/errors';

const KEY = 'sk-brave-secret-123';
const CLAIM = 'the moon is made of unique-claim-text';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function make(fetchImpl: typeof fetch, extra: Record<string, unknown> = {}): BraveSearchAdapter {
  return new BraveSearchAdapter({ apiKey: KEY, fetchImpl, ...extra });
}

async function failure(p: Promise<unknown>): Promise<SearchError> {
  try {
    await p;
  } catch (e) {
    return e as SearchError;
  }
  throw new Error('expected rejection');
}

describe('BraveSearchAdapter', () => {
  it('sends the key only in the token header, credentials omitted', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const f = (async (url: string, init: RequestInit) => {
      seen = { url: String(url), init };
      return jsonResponse({ web: { results: [] } });
    }) as unknown as typeof fetch;
    await make(f).search({ claim: CLAIM });
    expect(seen!.url.startsWith('https://api.search.brave.com/res/v1/web/search?')).toBe(true);
    expect(seen!.url).not.toContain(KEY);
    expect(new URL(seen!.url).searchParams.get('q')).toBe(CLAIM);
    expect(new URL(seen!.url).searchParams.get('count')).toBe('10');
    const h = seen!.init.headers as Record<string, string>;
    expect(h['X-Subscription-Token']).toBe(KEY);
    expect(h.Accept).toBe('application/json');
    expect(seen!.init.credentials).toBe('omit');
    expect(seen!.init.redirect).toBe('error');
  });

  it('maps results, strips HTML, drops bad ones', async () => {
    const f = (async () =>
      jsonResponse({
        web: {
          results: [
            { title: ' A ', url: 'https://www.example.com/a', description: 'Hi <strong>there</strong> <b>x</b>', page_age: '2024-01-01T00:00:00' },
            { title: 'B', url: 'https://b.org/x', age: '2 days ago' },
            { title: '', url: 'https://c.org/' },
            { title: 'D', url: 'ftp://d.org/' },
            { title: 'E', url: 'https://e.org/' + 'a'.repeat(2100) }
          ]
        }
      })) as unknown as typeof fetch;
    const out = await make(f).search({ claim: CLAIM });
    expect(out.provider).toBe('brave');
    expect(out.searchesRun).toBe(1);
    expect(out.cliVersion).toBeNull();
    expect(out.cliVersionMatchesPinned).toBeNull();
    expect(out.results).toHaveLength(2);
    expect(out.results[0]).toEqual({
      title: 'A',
      url: 'https://www.example.com/a',
      normalizedUrl: 'https://example.com/a',
      excerpt: 'Hi there x',
      excerptField: 'description',
      publisher: 'example.com',
      publishedAt: '2024-01-01T00:00:00'
    });
    expect(out.results[1]!.publishedAt).toBe('2 days ago');
    expect(out.results[1]!.excerpt).toBeNull();
  });

  it('returns empty results when web is missing', async () => {
    const out = await make((async () => jsonResponse({})) as unknown as typeof fetch).search({ claim: CLAIM });
    expect(out.results).toEqual([]);
  });

  it('maps statuses to error kinds', async () => {
    for (const [status, kind] of [[401, 'signed-out'], [403, 'signed-out'], [429, 'limit'], [500, 'cli-failed']] as const) {
      const e = await failure(make((async () => jsonResponse({}, status)) as unknown as typeof fetch).search({ claim: CLAIM }));
      expect(e).toBeInstanceOf(SearchError);
      expect(e.kind).toBe(kind);
    }
  });

  it('non-JSON body is cli-failed', async () => {
    const f = (async () => new Response('<html>', { status: 200 })) as unknown as typeof fetch;
    expect((await failure(make(f).search({ claim: CLAIM }))).kind).toBe('cli-failed');
  });

  it('times out via abort', async () => {
    const f = ((_u: string, init: RequestInit) =>
      new Promise((_r, rej) => {
        init.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
      })) as unknown as typeof fetch;
    const e = await failure(make(f, { timeoutMs: 20 }).search({ claim: CLAIM }));
    expect(e.kind).toBe('timeout');
  });

  it('caller abort is cancelled', async () => {
    const f = ((_u: string, init: RequestInit) =>
      new Promise((_r, rej) => {
        init.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
      })) as unknown as typeof fetch;
    const ac = new AbortController();
    const p = make(f).search({ claim: CLAIM }, { signal: ac.signal });
    ac.abort();
    expect((await failure(p)).kind).toBe('cancelled');
  });

  it('ENOTFOUND is offline and error leaks neither key nor claim', async () => {
    const f = (async () => {
      throw new TypeError(`fetch failed ${KEY} ${CLAIM}`, { cause: { code: 'ENOTFOUND' } });
    }) as unknown as typeof fetch;
    const e = await failure(make(f).search({ claim: CLAIM }));
    expect(e.kind).toBe('offline');
    const text = JSON.stringify(e) + e.message + String(e.stack);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain('unique-claim-text');
  });

  it('other fetch failures are cli-failed', async () => {
    const f = (async () => {
      throw new TypeError('boom');
    }) as unknown as typeof fetch;
    expect((await failure(make(f).search({ claim: CLAIM }))).kind).toBe('cli-failed');
  });

  it('rejects an empty apiKey', () => {
    expect(() => new BraveSearchAdapter({ apiKey: '' })).toThrow(TypeError);
  });
});
