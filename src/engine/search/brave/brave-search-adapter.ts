import { SearchError } from '../../cli/errors'
import type { SearchAdapter, SearchOptions, SearchOutcome, SearchRequest, SearchResult } from '../types'
import { isHttpUrl, normalizeResultUrl, publisherFromUrl } from '../url'

export interface BraveSearchAdapterOptions {
  /** Passed in by the caller; never read from env, file or bundle. */
  apiKey: string
  fetchImpl?: typeof fetch
  /** Default 10000. */
  timeoutMs?: number
  /** Default 10, max 20. */
  count?: number
}

const ENDPOINT = 'https://api.search.brave.com/res/v1/web/search'
const MAX_URL = 2048
const MAX_RESULTS = 25
const OFFLINE_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'])

interface RawResult {
  title?: unknown
  url?: unknown
  description?: unknown
  page_age?: unknown
  age?: unknown
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null
}

function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, '').trim()
}

function mapResult(r: RawResult): SearchResult | null {
  const title = typeof r.title === 'string' ? r.title.trim() : ''
  const url = typeof r.url === 'string' ? r.url : ''
  if (!title || !url || url.length > MAX_URL || !isHttpUrl(url)) return null
  const desc = str(r.description)
  const excerpt = desc ? stripTags(desc) : ''
  return {
    title,
    url,
    normalizedUrl: normalizeResultUrl(url),
    excerpt: excerpt || null,
    excerptField: excerpt ? 'description' : null,
    publisher: publisherFromUrl(url),
    publishedAt: str(r.page_age) ?? str(r.age)
  }
}

function causeCode(e: unknown): string | null {
  const c = (e as { cause?: { code?: unknown } } | null)?.cause
  return c && typeof c.code === 'string' ? c.code : null
}

export class BraveSearchAdapter implements SearchAdapter {
  readonly id = 'brave' as const
  private readonly apiKey: string
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number
  private readonly count: number

  constructor(opts: BraveSearchAdapterOptions) {
    if (!opts || typeof opts.apiKey !== 'string' || opts.apiKey.trim() === '') {
      throw new TypeError('apiKey is required')
    }
    this.apiKey = opts.apiKey
    this.fetchImpl = opts.fetchImpl ?? fetch
    this.timeoutMs = opts.timeoutMs ?? 10000
    this.count = Math.min(Math.max(Math.trunc(opts.count ?? 10), 1), 20)
  }

  async search(req: SearchRequest, opts: SearchOptions = {}): Promise<SearchOutcome> {
    const callerSignal = opts.signal
    if (callerSignal?.aborted) throw new SearchError('cancelled')
    const ac = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      ac.abort()
    }, opts.timeoutMs ?? this.timeoutMs)
    const onAbort = (): void => ac.abort()
    callerSignal?.addEventListener('abort', onAbort, { once: true })
    try {
      const url = `${ENDPOINT}?${new URLSearchParams({ q: req.claim, count: String(this.count) }).toString()}`
      let res: Response
      try {
        res = await this.fetchImpl(url, {
          method: 'GET',
          headers: { Accept: 'application/json', 'X-Subscription-Token': this.apiKey },
          credentials: 'omit',
          redirect: 'error',
          signal: ac.signal
        })
      } catch (e) {
        if (timedOut) throw new SearchError('timeout')
        if (callerSignal?.aborted) throw new SearchError('cancelled')
        const code = causeCode(e)
        if (e instanceof TypeError && code && OFFLINE_CODES.has(code)) throw new SearchError('offline')
        throw new SearchError('cli-failed')
      }
      if (res.status === 401 || res.status === 403) throw new SearchError('signed-out')
      if (res.status === 429) throw new SearchError('limit')
      if (!res.ok) throw new SearchError('cli-failed')
      let body: unknown
      try {
        body = await res.json()
      } catch {
        if (timedOut) throw new SearchError('timeout')
        if (callerSignal?.aborted) throw new SearchError('cancelled')
        throw new SearchError('cli-failed')
      }
      const raw = (body as { web?: { results?: unknown } } | null)?.web?.results
      const results: SearchResult[] = []
      if (Array.isArray(raw)) {
        for (const r of raw) {
          if (results.length >= MAX_RESULTS) break
          if (!r || typeof r !== 'object') continue
          const m = mapResult(r as RawResult)
          if (m) results.push(m)
        }
      }
      return { results, provider: 'brave', searchesRun: 1, cliVersion: null, cliVersionMatchesPinned: null }
    } finally {
      clearTimeout(timer)
      callerSignal?.removeEventListener('abort', onAbort)
    }
  }
}
