// Spike-only extractor: reads raw tool-result events from `claude -p --verbose
// --output-format stream-json`. Never reads model text. Not a product parser.

export type RawShape = 'tool_use_result' | 'tool_result_links' | 'web_search_tool_result' | 'none'

export interface SpikeRawResult {
  title: string
  url: string
  excerpt: string | null
  excerptField: string | null
  publishedField: string | null
  shape: RawShape
}

export interface SpikeExtraction {
  results: SpikeRawResult[]
  shapesSeen: RawShape[]
  initTools: string[] | null
  cliVersion: string | null
  modelSummaryPresent: boolean
  excerptFieldsSeen: string[]
  parseErrors: number
}

const EXCERPT_KEYS = ['excerpt', 'snippet', 'description', 'page_content', 'text', 'content']
const DATE_KEYS = ['page_age', 'published', 'publishedAt', 'date']

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function isHttpUrl(url: string): boolean {
  try {
    const p = new URL(url).protocol
    return p === 'http:' || p === 'https:'
  } catch {
    return false
  }
}

function toResult(o: Obj, shape: RawShape): SpikeRawResult | null {
  if (typeof o.title !== 'string' || typeof o.url !== 'string') return null
  if (o.title.trim() === '' || !isHttpUrl(o.url)) return null
  let excerpt: string | null = null
  let excerptField: string | null = null
  for (const k of EXCERPT_KEYS) {
    const v = o[k]
    if (typeof v === 'string' && v.trim() !== '') {
      excerpt = v
      excerptField = k
      break
    }
  }
  const publishedField = DATE_KEYS.find((k) => o[k] !== undefined && o[k] !== null && o[k] !== '') ?? null
  return { title: o.title, url: o.url, excerpt, excerptField, publishedField, shape }
}

/** Collect objects that carry both title and url at any depth. */
const MAX_DEPTH = 64

function collectTitled(v: unknown, out: Obj[], depth = 0): void {
  if (depth > MAX_DEPTH) return
  if (Array.isArray(v)) {
    for (const x of v) collectTitled(x, out, depth + 1)
  } else if (isObj(v)) {
    if (typeof v.title === 'string' && typeof v.url === 'string') out.push(v)
    for (const x of Object.values(v)) if (typeof x === 'object' && x !== null) collectTitled(x, out, depth + 1)
  }
}

/** Find the JSON array following `Links:`; returns parsed array and the text after it. */
function parseLinks(text: string): { links: unknown[]; after: string } | null {
  for (let at = text.indexOf('Links:'); at >= 0; at = text.indexOf('Links:', at + 1)) {
    const parsed = parseLinksAt(text, at)
    if (parsed) return parsed
  }
  return null
}

function parseLinksAt(text: string, at: number): { links: unknown[]; after: string } | null {
  const start = text.indexOf('[', at)
  if (start < 0) return null
  let depth = 0
  let inStr = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (inStr) {
      if (c === '\\') i++
      else if (c === '"') inStr = false
    } else if (c === '"') inStr = true
    else if (c === '[') depth++
    else if (c === ']' && --depth === 0) {
      try {
        const links = JSON.parse(text.slice(start, i + 1))
        return Array.isArray(links) ? { links, after: text.slice(i + 1) } : null
      } catch {
        return null
      }
    }
  }
  return null
}

function blockTexts(block: Obj): string[] {
  const c = block.content
  if (typeof c === 'string') return [c]
  if (Array.isArray(c)) return c.filter(isObj).flatMap((x) => (typeof x.text === 'string' ? [x.text] : []))
  return []
}

export function extractRawSearchResults(lines: string[]): SpikeExtraction {
  const out: SpikeExtraction = {
    results: [],
    shapesSeen: [],
    initTools: null,
    cliVersion: null,
    modelSummaryPresent: false,
    excerptFieldsSeen: [],
    parseErrors: 0
  }
  const seen = new Set<string>()

  const add = (items: Obj[], shape: RawShape): void => {
    for (const item of items) {
      const r = toResult(item, shape)
      if (!r) continue
      if (seen.has(r.url)) continue
      seen.add(r.url)
      if (!out.shapesSeen.includes(shape)) out.shapesSeen.push(shape)
      if (r.excerptField && !out.excerptFieldsSeen.includes(r.excerptField)) out.excerptFieldsSeen.push(r.excerptField)
      out.results.push(r)
    }
  }

  for (const line of lines) {
    let ev: unknown
    try {
      ev = JSON.parse(line)
    } catch {
      out.parseErrors++
      continue
    }
    if (!isObj(ev)) continue

    if (ev.type === 'system' && ev.subtype === 'init') {
      if (Array.isArray(ev.tools)) out.initTools = ev.tools.filter((t): t is string => typeof t === 'string')
      if (typeof ev.claude_code_version === 'string') out.cliVersion = ev.claude_code_version
      continue
    }
    if (ev.type !== 'user' && ev.type !== 'assistant') continue
    const isUser = ev.type === 'user'

    // (a) structured tool_use_result
    const tur = ev.tool_use_result ?? ev.toolUseResult
    if (isUser && isObj(tur) && Array.isArray(tur.results)) {
      const found: Obj[] = []
      collectTitled(tur.results, found)
      add(found, 'tool_use_result')
    }

    const content = isObj(ev.message) && Array.isArray(ev.message.content) ? ev.message.content : []
    for (const block of content) {
      if (!isObj(block)) continue
      // (b) Links: [...] inside a tool_result block
      if (isUser && block.type === 'tool_result') {
        for (const text of blockTexts(block)) {
          const parsed = parseLinks(text)
          if (!parsed) continue
          add(parsed.links.filter(isObj), 'tool_result_links')
          if (parsed.after.trim() !== '') out.modelSummaryPresent = true
        }
      }
      // (c) web_search_tool_result blocks
      if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
        add(
          block.content.filter((x): x is Obj => isObj(x) && x.type === 'web_search_result'),
          'web_search_tool_result'
        )
      }
    }
  }

  if (out.shapesSeen.length === 0) out.shapesSeen.push('none')
  return out
}
