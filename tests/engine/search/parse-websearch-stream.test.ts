import { describe, expect, it } from 'vitest';
import { hasRecognisableEmptyPayload, parseWebSearchStream } from '../../../src/engine/search/parse-websearch-stream';

const turEvent = (results: unknown) => ({ type: 'user', tool_use_result: { results } });
const linksEvent = (text: string, extra: object = {}) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: text, ...extra }] }
});
const item = (n: number, extra: object = {}) => ({ title: `T${n}`, url: `https://example.com/p${n}`, ...extra });

describe('parseWebSearchStream', () => {
  it('reads tool_use_result', () => {
    const r = parseWebSearchStream([turEvent([{ tool_use_id: 'x', content: [item(1), item(2)] }])]);
    expect(r.results.map((x) => x.url)).toEqual(['https://example.com/p1', 'https://example.com/p2']);
    expect(r.shapesSeen).toEqual(['tool_use_result']);
    expect(r.results[0]!.publisher).toBe('example.com');
  });

  it('reads Links JSON and ignores prose after it', () => {
    const text = `Web search results:\n\nLinks: ${JSON.stringify([item(1)])}\n\nSee https://evil.test/x for more`;
    const r = parseWebSearchStream([linksEvent(text)]);
    expect(r.results).toHaveLength(1);
    expect(r.shapesSeen).toEqual(['tool_result_links']);
    expect(r.results[0]!.excerpt).toBeNull();
  });

  it('reads web_search_tool_result blocks', () => {
    const ev = {
      type: 'assistant',
      message: {
        content: [{ type: 'web_search_tool_result', content: [{ type: 'web_search_result', ...item(1, { page_age: '2 days ago', encrypted_content: 'SECRET' }) }] }]
      }
    };
    const r = parseWebSearchStream([ev]);
    expect(r.shapesSeen).toEqual(['web_search_tool_result']);
    expect(r.results[0]!.publishedAt).toBe('2 days ago');
    expect(r.results[0]!.excerpt).toBeNull();
  });

  it('ignores URLs in assistant text and result text', () => {
    const r = parseWebSearchStream([
      { type: 'assistant', message: { content: [{ type: 'text', text: 'see https://a.test/x' }] } },
      { type: 'result', subtype: 'success', is_error: false, result: 'https://b.test/y Links: [{"title":"t","url":"https://b.test/y"}]' }
    ]);
    expect(r.results).toEqual([]);
    expect(r.resultEvent).toEqual({ isError: false, subtype: 'success' });
  });

  it('takes excerpts only from raw fields', () => {
    const r = parseWebSearchStream([
      turEvent([item(1, { snippet: '  hello  ', encrypted_content: 'x' }), item(2, { encrypted_content: 'x' }), item(3, { snippet: '', text: 'T' })])
    ]);
    expect(r.results.map((x) => [x.excerpt, x.excerptField])).toEqual([
      ['hello', 'snippet'],
      [null, null],
      ['T', 'text']
    ]);
  });

  it('cuts long excerpts at 600 chars on a word boundary', () => {
    const long = 'word '.repeat(200);
    const r = parseWebSearchStream([turEvent([item(1, { description: long })])]);
    const ex = r.results[0]!.excerpt as string;
    expect(ex.length).toBeLessThanOrEqual(600);
    expect(ex.endsWith('word')).toBe(true);
    const mid = parseWebSearchStream([turEvent([item(1, { description: 'x'.repeat(10) + ' ' + 'y'.repeat(700) })])]);
    expect(mid.results[0]!.excerpt).toBe('x'.repeat(10));
  });

  it('drops invalid entries', () => {
    const r = parseWebSearchStream([
      turEvent([
        item(1, { title: '   ' }),
        { title: 'ftp', url: 'ftp://x.test/a' },
        { title: 'bad', url: 'not a url' },
        { title: 'long', url: 'https://x.test/' + 'a'.repeat(2100) },
        item(5)
      ])
    ]);
    expect(r.results.map((x) => x.title)).toEqual(['T5']);
  });

  it('dedupes by normalized URL, first wins, and caps at 25', () => {
    const d = parseWebSearchStream([
      turEvent([
        { title: 'A', url: 'https://www.example.com/a/' },
        { title: 'B', url: 'https://example.com/a' }
      ])
    ]);
    expect(d.results.map((x) => x.title)).toEqual(['A']);
    const many = parseWebSearchStream([turEvent(Array.from({ length: 40 }, (_, i) => item(i)))]);
    expect(many.results).toHaveLength(25);
  });

  it('counts calls and errors and reads init', () => {
    const r = parseWebSearchStream([
      { type: 'system', subtype: 'init', tools: ['WebSearch'], claude_code_version: '2.1.332' },
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'WebSearch', id: 't1' }, { type: 'tool_use', name: 'Other' }] } },
      linksEvent('boom', { is_error: true })
    ]);
    expect(r).toMatchObject({ webSearchCalls: 1, webSearchToolResults: 1, toolErrors: 1, initTools: ['WebSearch'], cliVersion: '2.1.332' });
  });
});

describe('hasRecognisableEmptyPayload', () => {
  it('detects empty payloads', () => {
    expect(hasRecognisableEmptyPayload([turEvent([])])).toBe(true);
    expect(hasRecognisableEmptyPayload([linksEvent('Links: []')])).toBe(true);
    expect(hasRecognisableEmptyPayload([{ type: 'user', message: { content: [{ type: 'tool_result', content: [] }] } }])).toBe(true);
  });
  it('is false when results exist or payload unrecognised', () => {
    expect(hasRecognisableEmptyPayload([turEvent([item(1)])])).toBe(false);
    expect(hasRecognisableEmptyPayload([{ type: 'user', foo: 1 }])).toBe(false);
    expect(hasRecognisableEmptyPayload([])).toBe(false);
  });
});

describe('drift: non-empty payload with unknown item shape', () => {
  it('is not a recognisable empty payload (tool_use_result)', () => {
    const ev = turEvent([{ tool_use_id: 'x', content: [{ name: 'T', link: 'https://example.com/a' }] }]);
    expect(parseWebSearchStream([ev]).results).toEqual([]);
    expect(hasRecognisableEmptyPayload([ev])).toBe(false);
  });
  it('is not a recognisable empty payload (Links)', () => {
    const ev = linksEvent(`Links: ${JSON.stringify([{ name: 'T', link: 'https://example.com/a' }])}`);
    expect(hasRecognisableEmptyPayload([ev])).toBe(false);
  });
  it('drift in one payload is not hidden by a genuinely empty payload in another', () => {
    const drifted = turEvent([{ tool_use_id: 'x', content: [{ name: 'T', link: 'https://example.com/a' }] }]);
    const empty = turEvent([{ tool_use_id: 'y', content: [] }]);
    expect(hasRecognisableEmptyPayload([drifted, empty])).toBe(false);
    const driftedLinks = linksEvent(`Links: ${JSON.stringify([{ name: 'T', link: 'https://example.com/a' }])}`);
    expect(hasRecognisableEmptyPayload([driftedLinks, linksEvent('Links: []')])).toBe(false);
    const renamedMarker = linksEvent('Sources: [{"title":"T","url":"https://example.com/a"}]');
    expect(hasRecognisableEmptyPayload([renamedMarker, linksEvent('Links: []')])).toBe(false);
  });
  it('still treats genuinely empty containers as empty', () => {
    expect(hasRecognisableEmptyPayload([turEvent([{ tool_use_id: 'x', content: [] }])])).toBe(true);
    expect(hasRecognisableEmptyPayload([linksEvent('Links: []')])).toBe(true);
  });
});
