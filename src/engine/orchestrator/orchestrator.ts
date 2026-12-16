import { mapScoreToBand } from '../contract/bands'
import { checkErrorFrom, type CheckError } from '../contract/errors'
import { VerificationResultSchema } from '../contract/schemas'
import type { Evidence, VerificationResult } from '../contract/types'
import type { NodeRuntime } from '../cli/resolve'
import { createModelAdapter, ModelError, type JudgeOutput, type JudgeSource, type ModelAdapter, type TriageReason } from '../model'
import { createSearchAdapter, MAX_CLAIM_CHARS, type SearchAdapter, type SearchResult } from '../search'
import { filterCitations } from './citations'
import { fillMissingExcerpts, noExcerptFetcher, type ExcerptFetcher } from './excerpts'
import { applyEvidenceRules } from './rules'
import { stripUrls } from './text'

export type CheckStage = 'triage' | 'searching' | 'reading-sources' | 'weighing'

export interface CheckRequest {
  claim: string
}

export interface CheckMeta {
  searchesRun: number
  retrievedCount: number
  droppedCitations: number
  excerptsFetched: number
  cliVersion: string | null
  cliVersionMatchesPinned: boolean | null
}

export type CheckOutcome =
  | { ok: true; result: VerificationResult; meta: CheckMeta }
  | { ok: false; error: CheckError }

export interface OrchestratorDeps {
  search: SearchAdapter
  model: ModelAdapter
  excerpts?: ExcerptFetcher
  now?: () => Date
  judgeAttempts?: number
}

export interface CheckOptions {
  signal?: AbortSignal
  onStage?: (stage: CheckStage) => void
}

export interface Orchestrator {
  check(req: CheckRequest, opts?: CheckOptions): Promise<CheckOutcome>
}

const TRIAGE_EXPLANATIONS: Record<TriageReason, string> = {
  verifiable: 'This claim cannot be checked against evidence.',
  opinion: 'This is an opinion, so it cannot be checked against evidence.',
  prediction: 'This is a prediction about the future, so it cannot be checked against evidence yet.',
  'too-vague': 'This claim is too vague to be checked against evidence.',
  'not-factual': 'This is not a factual claim, so it cannot be checked against evidence.',
  other: 'This claim cannot be checked against evidence.'
}

const EMPTY_META: CheckMeta = {
  searchesRun: 0,
  retrievedCount: 0,
  droppedCitations: 0,
  excerptsFetched: 0,
  cliVersion: null,
  cliVersionMatchesPinned: null
}

const cancelled = (): CheckOutcome => ({ ok: false, error: checkErrorFrom(new ModelError('cancelled')) })

class Stop extends Error {
  constructor(readonly outcome: CheckOutcome) {
    super('stop')
  }
}

export class DefaultOrchestrator implements Orchestrator {
  private readonly search: SearchAdapter
  private readonly model: ModelAdapter
  private readonly excerpts: ExcerptFetcher
  private readonly now: () => Date
  private readonly judgeAttempts: number

  constructor(deps: OrchestratorDeps) {
    this.search = deps.search
    this.model = deps.model
    this.excerpts = deps.excerpts ?? noExcerptFetcher
    this.now = deps.now ?? (() => new Date())
    this.judgeAttempts = Math.max(1, deps.judgeAttempts ?? 2)
  }

  async check(req: CheckRequest, opts: CheckOptions = {}): Promise<CheckOutcome> {
    const claim = req.claim.trim()
    if (claim.length === 0 || claim.length > MAX_CLAIM_CHARS) {
      throw new TypeError('claim must be 1–2000 characters')
    }
    try {
      return await this.run(claim, opts)
    } catch (e) {
      if (e instanceof Stop) return e.outcome
      if (opts.signal?.aborted) return cancelled()
      return { ok: false, error: checkErrorFrom(e) }
    }
  }

  private async run(claim: string, opts: CheckOptions): Promise<CheckOutcome> {
    const signal = opts.signal
    const sig = signal ? { signal } : {}
    const guard = (): void => {
      if (signal?.aborted) throw new Stop(cancelled())
    }
    const stage = (s: CheckStage): void => {
      guard()
      try {
        opts.onStage?.(s)
      } catch {
        // a listener must not break the check
      }
    }
    const build = (r: Omit<VerificationResult, 'claim' | 'label' | 'checkedAt'>): VerificationResult => ({
      claim,
      label: mapScoreToBand(r.score),
      checkedAt: this.now().toISOString(),
      ...r
    })
    const finish = (result: VerificationResult, meta: CheckMeta): CheckOutcome => {
      const parsed = VerificationResultSchema.safeParse(result)
      if (!parsed.success) return { ok: false, error: checkErrorFrom(new ModelError('schema-invalid')) }
      return { ok: true, result, meta }
    }

    stage('triage')
    const triage = await this.model.triage(claim, sig)
    guard()
    if (!triage.verifiable) {
      return finish(
        build({
          score: null,
          explanation: TRIAGE_EXPLANATIONS[triage.reason],
          supporting: [],
          contradicting: [],
          limitations: ['CHECKFY did not search, because the claim cannot be checked against evidence.']
        }),
        { ...EMPTY_META }
      )
    }

    stage('searching')
    const found = await this.search.search({ claim }, sig)
    guard()
    const meta: CheckMeta = {
      searchesRun: found.searchesRun,
      retrievedCount: found.results.length,
      droppedCitations: 0,
      excerptsFetched: 0,
      cliVersion: found.cliVersion,
      cliVersionMatchesPinned: found.cliVersionMatchesPinned
    }
    if (found.results.length === 0) {
      return finish(
        build({
          score: null,
          explanation: 'No sources were found for this claim.',
          supporting: [],
          contradicting: [],
          limitations: ['The web search returned no results.']
        }),
        meta
      )
    }

    stage('reading-sources')
    const { excerpts, fetched } = await fillMissingExcerpts(found.results, this.excerpts, sig)
    guard()
    meta.excerptsFetched = fetched

    stage('weighing')
    const sources: JudgeSource[] = found.results.map((r: SearchResult) => ({
      url: r.url,
      title: r.title,
      publisher: r.publisher,
      publishedAt: r.publishedAt,
      excerpt: r.excerpt ?? excerpts.get(r.normalizedUrl) ?? ''
    }))

    for (let attempt = 1; attempt <= this.judgeAttempts; attempt++) {
      const judged: JudgeOutput = await this.model.judge(claim, sources, sig)
      guard()
      const filtered = filterCitations(judged.assessments, found.results, excerpts)
      meta.droppedCitations = filtered.dropped
      const outcome = applyEvidenceRules({ verifiable: judged.verifiable, score: judged.score, filtered })

      let score: number | null
      let ruleLimitation: string | null = null
      if (outcome.kind === 'scored') {
        score = outcome.score
      } else if (outcome.kind === 'na') {
        score = null
        ruleLimitation = outcome.limitation
      } else if (filtered.dropped > 0) {
        score = null
        ruleLimitation = 'Some cited sources were not among the retrieved results and were removed.'
      } else {
        continue
      }

      const supporting: Evidence[] = filtered.supporting.map((c) => c.evidence)
      const contradicting: Evidence[] = filtered.contradicting.map((c) => c.evidence)
      const limitations: string[] = []
      if (ruleLimitation !== null) limitations.push(ruleLimitation)
      limitations.push(...judged.limitations.map(stripUrls))
      const noExcerpt = [...supporting, ...contradicting].filter((e) => e.excerpt === '').length
      if (noExcerpt > 0) {
        limitations.push(`${noExcerpt} ${noExcerpt === 1 ? 'source' : 'sources'} had no excerpt, so only their titles were used.`)
      }
      if (filtered.dropped > 0) {
        limitations.push(
          `${filtered.dropped} cited ${filtered.dropped === 1 ? 'source was' : 'sources were'} removed because they were not among the search results.`
        )
      }
      return finish(
        build({ score, explanation: stripUrls(judged.explanation), supporting, contradicting, limitations }),
        meta
      )
    }
    return { ok: false, error: checkErrorFrom(new ModelError('schema-invalid')) }
  }
}

export function createOrchestrator(deps: OrchestratorDeps): Orchestrator {
  return new DefaultOrchestrator(deps)
}

export function createDefaultOrchestrator(opts: { runtime: NodeRuntime; excerpts?: ExcerptFetcher }): Orchestrator {
  return createOrchestrator({
    search: createSearchAdapter({ runtime: opts.runtime }),
    model: createModelAdapter({ runtime: opts.runtime }),
    ...(opts.excerpts ? { excerpts: opts.excerpts } : {})
  })
}
