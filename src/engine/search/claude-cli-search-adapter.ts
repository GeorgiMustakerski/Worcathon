import { CLAUDE_SEARCH_ARGS } from '../cli/claude-args'
import { classifyCliFailure } from '../cli/classify'
import { SearchError } from '../cli/errors'
import { PINNED_CLI_VERSION } from '../cli/pinned-version'
import { resolveClaudeCli, type NodeRuntime } from '../cli/resolve'
import { runClaudeCli } from '../cli/run'
import { hasRecognisableEmptyPayload, parseWebSearchStream } from './parse-websearch-stream'
import { buildSearchPrompt, MAX_CLAIM_CHARS } from './search-prompt'
import type { SearchAdapter, SearchOptions, SearchOutcome, SearchRequest } from './types'

export interface ClaudeCliSearchAdapterOptions {
  runtime: NodeRuntime
  timeoutMs?: number
  resolve?: typeof resolveClaudeCli
  run?: typeof runClaudeCli
}

const DEFAULT_TIMEOUT_MS = 120000

export class ClaudeCliSearchAdapter implements SearchAdapter {
  readonly id = 'claude-cli' as const
  private readonly runtime: NodeRuntime
  private readonly timeoutMs: number
  private readonly resolve: typeof resolveClaudeCli
  private readonly run: typeof runClaudeCli

  constructor(opts: ClaudeCliSearchAdapterOptions) {
    this.runtime = opts.runtime
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.resolve = opts.resolve ?? resolveClaudeCli
    this.run = opts.run ?? runClaudeCli
  }

  async search(req: SearchRequest, opts: SearchOptions = {}): Promise<SearchOutcome> {
    const claim = typeof req?.claim === 'string' ? req.claim.trim() : ''
    if (claim === '' || claim.length > MAX_CLAIM_CHARS) {
      throw new TypeError('claim must be 1–2000 characters')
    }
    const signal = opts.signal
    if (signal?.aborted) throw new SearchError('cancelled')

    const loc = await this.resolve({ runtime: this.runtime })
    if (!loc) throw new SearchError('cli-missing')

    const run = await this.run(loc, CLAUDE_SEARCH_ARGS, buildSearchPrompt(claim), {
      timeoutMs: opts.timeoutMs ?? this.timeoutMs,
      ...(signal ? { signal } : {})
    })
    if (run.aborted) throw new SearchError('cancelled')
    if (run.outputTooLarge) throw new SearchError('output-unparseable', run.exitCode)
    const failure = classifyCliFailure(run)
    if (failure) throw new SearchError(failure, run.exitCode)

    const parsed = parseWebSearchStream(run.events)
    if (parsed.initTools?.some((t) => t !== 'WebSearch')) throw new SearchError('cli-failed', run.exitCode)
    if (parsed.webSearchCalls === 0) throw new SearchError('output-unparseable', run.exitCode)
    if (parsed.webSearchToolResults > 0 && parsed.toolErrors >= parsed.webSearchToolResults) {
      throw new SearchError('cli-failed', run.exitCode)
    }
    if (
      parsed.webSearchToolResults > parsed.toolErrors &&
      parsed.results.length === 0 &&
      parsed.shapesSeen.length === 0 &&
      !hasRecognisableEmptyPayload(run.events)
    ) {
      throw new SearchError('output-unparseable', run.exitCode)
    }

    return {
      results: parsed.results,
      provider: 'claude-cli',
      searchesRun: parsed.webSearchCalls,
      cliVersion: parsed.cliVersion,
      cliVersionMatchesPinned: parsed.cliVersion === null ? null : parsed.cliVersion === PINNED_CLI_VERSION
    }
  }
}

export function createSearchAdapter(opts: ClaudeCliSearchAdapterOptions): SearchAdapter {
  return new ClaudeCliSearchAdapter(opts)
}
