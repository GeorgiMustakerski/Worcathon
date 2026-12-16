import { isHttpUrl, normalizeResultUrl, publisherFromUrl } from './url';
import type { SearchResult } from './types';

export type RawShape = 'tool_use_result' | 'tool_result_links' | 'web_search_tool_result';

export interface ParsedWebSearch {
  /** Dedup by normalizedUrl, first wins, order kept. */
  results: SearchResult[];
  shapesSeen: RawShape[];
  /** Assistant tool_use blocks named 'WebSearch'. */
  webSearchCalls: number;
  webSearchToolResults: number;
  /** Tool results with is_error:true. */
  toolErrors: number;
  initTools: string[] | null;
  cliVersion: string | null;
  resultEvent: { isError: boolean; subtype: string | null } | null;
}

/** The shape the spike recorded in spike/spike-result.json (resultShape). */
export const SPIKE_RESULT_SHAPE: RawShape = 'tool_use_result';

const EXCERPT_KEYS = ['excerpt', 'snippet', 'description', 'page_content', 'text', 'content'];
const DATE_KEYS = ['page_age', 'published', 'publishedAt', 'date'];
const EXCERPT_MAX = 600;
const URL_MAX = 2048;
const RESULTS_MAX = 25;
const MAX_DEPTH = 64;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function cutExcerpt(text: string): string {
  const t = text.trim();
  if (t.length <= EXCERPT_MAX) return t;
  const head = t.slice(0, EXCERPT_MAX);
  // Cut on a word boundary unless the next char already ends a word.
  if (/\s/.test(t[EXCERPT_MAX] ?? '')) return head.trim();
  const ws = head.search(/\s\S*$/);
  return (ws > 0 ? head.slice(0, ws) : head).trim();
}

function toResult(o: Obj): SearchResult | null {
  if (typeof o.title !== 'string' || typeof o.url !== 'string') return null;
  const title = o.title.trim();
  if (title === '' || o.url.length > URL_MAX || !isHttpUrl(o.url)) return null;
  let excerpt: string | null = null;
  let excerptField: string | null = null;
  for (const k of EXCERPT_KEYS) {
    const v = o[k];
    if (typeof v === 'string' && v.trim() !== '') {
      excerpt = cutExcerpt(v);
      excerptField = k;
      break;
    }
  }
  let publishedAt: string | null = null;
  for (const k of DATE_KEYS) {
    const v = o[k];
    if (typeof v === 'string' && v !== '') {
      publishedAt = v;
      break;
    }
  }
  return {
    title,
    url: o.url,
    normalizedUrl: normalizeResultUrl(o.url),
    excerpt,
    excerptField,
    publisher: publisherFromUrl(o.url),
    publishedAt
  };
}

function collectTitled(v: unknown, out: Obj[], depth = 0): void {
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(v)) {
    for (const x of v) collectTitled(x, out, depth + 1);
  } else if (isObj(v)) {
    if (typeof v.title === 'string' && typeof v.url === 'string') out.push(v);
    for (const x of Object.values(v)) if (typeof x === 'object' && x !== null) collectTitled(x, out, depth + 1);
  }
}

/** The JSON array after a `Links:` marker; text after the array is ignored. */
function parseLinks(text: string): unknown[] | null {
  for (let at = text.indexOf('Links:'); at >= 0; at = text.indexOf('Links:', at + 1)) {
    const start = text.indexOf('[', at);
    if (start < 0) return null;
    let depth = 0;
    let inStr = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        if (c === '\\') i++;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === '[') depth++;
      else if (c === ']' && --depth === 0) {
        try {
          const links = JSON.parse(text.slice(start, i + 1));
          if (Array.isArray(links)) return links;
        } catch {
          // try the next marker
        }
        break;
      }
    }
  }
  return null;
}

function blockTexts(block: Obj): string[] {
  const c = block.content;
  if (typeof c === 'string') return [c];
  if (Array.isArray(c)) return c.filter(isObj).flatMap((x) => (typeof x.text === 'string' ? [x.text] : []));
  return [];
}

interface Payloads {
  items: Array<{ obj: Obj; shape: RawShape }>;
  emptyPayloads: number;
  /** Non-empty tool results that yielded neither items nor a recognised empty payload (format drift). */
  unrecognisedPayloads: number;
}

function walk(
  events: unknown[],
  hooks: {
    init?: (ev: Obj) => void;
    assistantBlock?: (b: Obj) => void;
    toolResultBlock?: (b: Obj) => void;
    result?: (ev: Obj) => void;
  }
): Payloads {
  const p: Payloads = { items: [], emptyPayloads: 0, unrecognisedPayloads: 0 };
  // rawEmpty: the raw container itself held nothing. A non-empty container with no recognised items is drift.
  const take = (list: Obj[], shape: RawShape, rawEmpty: boolean): void => {
    if (rawEmpty) p.emptyPayloads++;
    for (const obj of list) p.items.push({ obj, shape });
  };

  for (const ev of events) {
    if (!isObj(ev)) continue;
    if (ev.type === 'system' && ev.subtype === 'init') {
      hooks.init?.(ev);
      continue;
    }
    if (ev.type === 'result') {
      hooks.result?.(ev);
      continue;
    }
    const content = isObj(ev.message) && Array.isArray(ev.message.content) ? ev.message.content : [];
    if (ev.type === 'assistant') {
      for (const b of content) if (isObj(b)) hooks.assistantBlock?.(b);
    }
    if (ev.type === 'user') {
      // Per event: recognised = some payload gave items or was really empty; suspicious = non-empty payload with neither.
      let recognised = false;
      let suspicious = false;
      // (a) structured tool_use_result
      const tur = ev.tool_use_result ?? ev.toolUseResult;
      if (isObj(tur) && Array.isArray(tur.results)) {
        const found: Obj[] = [];
        collectTitled(tur.results, found);
        const rawEmpty = tur.results.every(
          (e) => isObj(e) && Array.isArray(e.content) && e.content.length === 0
        );
        take(found, 'tool_use_result', rawEmpty);
        if (found.length > 0 || rawEmpty) recognised = true;
        else suspicious = true;
      }
      for (const b of content) {
        if (!isObj(b) || b.type !== 'tool_result') continue;
        hooks.toolResultBlock?.(b);
        // (b) Links: [...] JSON array
        let blockLinks = false;
        for (const text of blockTexts(b)) {
          const links = parseLinks(text);
          if (!links) continue;
          blockLinks = true;
          const objs = links.filter(isObj);
          take(objs, 'tool_result_links', links.length === 0);
          if (objs.length > 0 || links.length === 0) recognised = true;
          else suspicious = true;
        }
        if (Array.isArray(b.content) && b.content.length === 0) {
          p.emptyPayloads++;
          recognised = true;
        } else if (!blockLinks && b.is_error !== true && blockTexts(b).some((t) => t.trim() !== '')) {
          suspicious = true;
        }
      }
      if (suspicious && !recognised) p.unrecognisedPayloads++;
    }
    // (c) web_search_tool_result blocks
    for (const b of content) {
      if (!isObj(b) || b.type !== 'web_search_tool_result') continue;
      hooks.toolResultBlock?.(b);
      if (Array.isArray(b.content)) {
        const found = b.content.filter((x): x is Obj => isObj(x) && x.type === 'web_search_result');
        take(found, 'web_search_tool_result', b.content.length === 0);
        if (found.length === 0 && b.content.length > 0) p.unrecognisedPayloads++;
      }
    }
  }
  return p;
}

export function parseWebSearchStream(events: unknown[]): ParsedWebSearch {
  const out: ParsedWebSearch = {
    results: [],
    shapesSeen: [],
    webSearchCalls: 0,
    webSearchToolResults: 0,
    toolErrors: 0,
    initTools: null,
    cliVersion: null,
    resultEvent: null
  };
  const payloads = walk(events, {
    init: (ev) => {
      if (Array.isArray(ev.tools)) out.initTools = ev.tools.filter((t): t is string => typeof t === 'string');
      if (typeof ev.claude_code_version === 'string') out.cliVersion = ev.claude_code_version;
    },
    assistantBlock: (b) => {
      if (b.type === 'tool_use' && b.name === 'WebSearch') out.webSearchCalls++;
    },
    toolResultBlock: (b) => {
      out.webSearchToolResults++;
      if (b.is_error === true) out.toolErrors++;
    },
    result: (ev) => {
      out.resultEvent = {
        isError: ev.is_error === true,
        subtype: typeof ev.subtype === 'string' ? ev.subtype : null
      };
    }
  });

  const seen = new Set<string>();
  for (const { obj, shape } of payloads.items) {
    const r = toResult(obj);
    if (!r || seen.has(r.normalizedUrl)) continue;
    if (out.results.length >= RESULTS_MAX) break;
    seen.add(r.normalizedUrl);
    if (!out.shapesSeen.includes(shape)) out.shapesSeen.push(shape);
    out.results.push(r);
  }
  return out;
}

/** True for an empty results[], empty `Links: []` or empty content[] tool result, with nothing usable found and no unrecognised non-empty payload anywhere in the run. */
export function hasRecognisableEmptyPayload(events: unknown[]): boolean {
  const p = walk(events, {});
  return p.emptyPayloads > 0 && p.items.length === 0 && p.unrecognisedPayloads === 0;
}
