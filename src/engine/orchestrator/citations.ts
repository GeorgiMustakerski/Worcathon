import type { Evidence } from '../contract/types'
import type { JudgeOutput, Strength } from '../model/types'
import { normalizeResultUrl, type SearchResult } from '../search'

export interface CitedEvidence {
  evidence: Evidence
  strength: Strength
}

export interface FilteredCitations {
  supporting: CitedEvidence[]
  contradicting: CitedEvidence[]
  dropped: number
}

const STRENGTH_RANK: Record<Strength, number> = { strong: 0, moderate: 1, weak: 2 }

function buildEvidence(result: SearchResult, excerpts: ReadonlyMap<string, string>): Evidence {
  const evidence: Evidence = {
    title: result.title,
    url: result.url,
    excerpt: result.excerpt ?? excerpts.get(result.normalizedUrl) ?? '',
    publisher: result.publisher
  }
  if (result.publishedAt !== null) evidence.publishedAt = result.publishedAt
  return evidence
}

export function filterCitations(
  assessments: JudgeOutput['assessments'],
  retrieved: readonly SearchResult[],
  excerpts: ReadonlyMap<string, string>
): FilteredCitations {
  const byUrl = new Map<string, SearchResult>()
  const order = new Map<string, number>()
  retrieved.forEach((r, i) => {
    if (!byUrl.has(r.normalizedUrl)) {
      byUrl.set(r.normalizedUrl, r)
      order.set(r.normalizedUrl, i)
    }
  })

  let dropped = 0
  const supports = new Map<string, Strength>()
  const contradicts = new Map<string, Strength>()
  const conflicted = new Set<string>()

  for (const a of assessments) {
    let key: string
    try {
      key = normalizeResultUrl(a.url)
    } catch {
      dropped++
      continue
    }
    if (!byUrl.has(key)) {
      dropped++
      continue
    }
    if (a.stance === 'irrelevant') continue
    const own = a.stance === 'supports' ? supports : contradicts
    if (!own.has(key)) own.set(key, a.strength)
  }

  for (const key of supports.keys()) {
    if (contradicts.has(key)) conflicted.add(key)
  }
  dropped += conflicted.size

  const build = (m: Map<string, Strength>): CitedEvidence[] =>
    [...m.entries()]
      .filter(([k]) => !conflicted.has(k))
      .sort(
        ([ka, sa], [kb, sb]) =>
          STRENGTH_RANK[sa] - STRENGTH_RANK[sb] || (order.get(ka) ?? 0) - (order.get(kb) ?? 0)
      )
      .map(([k, strength]) => ({ evidence: buildEvidence(byUrl.get(k)!, excerpts), strength }))

  return { supporting: build(supports), contradicting: build(contradicts), dropped }
}
