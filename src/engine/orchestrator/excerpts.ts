import type { SearchResult } from '../search'
import { clampExcerpt } from './text'

export interface ExcerptFetcher {
  fetchExcerpt(url: string, opts: { signal: AbortSignal }): Promise<string | null>
}

export const noExcerptFetcher: ExcerptFetcher = {
  fetchExcerpt: async () => null
}

export interface FillExcerptOptions {
  signal?: AbortSignal
  maxFetches?: number
  concurrency?: number
  budgetMs?: number
}

export async function fillMissingExcerpts(
  results: readonly SearchResult[],
  fetcher: ExcerptFetcher,
  opts: FillExcerptOptions
): Promise<{ excerpts: Map<string, string>; fetched: number }> {
  const maxFetches = opts.maxFetches ?? 10
  const concurrency = Math.max(1, opts.concurrency ?? 4)
  const budgetMs = opts.budgetMs ?? 12000

  const queue = results.filter((r) => r.excerpt === null).slice(0, maxFetches)
  const excerpts = new Map<string, string>()

  const controller = new AbortController()
  const abort = (): void => controller.abort()
  if (opts.signal?.aborted) abort()
  opts.signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, budgetMs)

  const aborted = new Promise<null>((resolve) => {
    if (controller.signal.aborted) resolve(null)
    controller.signal.addEventListener('abort', () => resolve(null), { once: true })
  })

  let next = 0
  const worker = async (): Promise<void> => {
    while (next < queue.length && !controller.signal.aborted) {
      const item = queue[next++]!
      try {
        const text = await Promise.race([
          fetcher.fetchExcerpt(item.url, { signal: controller.signal }),
          aborted
        ])
        if (text !== null && !controller.signal.aborted) {
          const clamped = clampExcerpt(text)
          if (clamped !== '') excerpts.set(item.normalizedUrl, clamped)
        }
      } catch {
        // title only
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', abort)
  }
  return { excerpts, fetched: excerpts.size }
}
