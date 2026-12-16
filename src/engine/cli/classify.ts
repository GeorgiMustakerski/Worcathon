import type { CliErrorKind } from './errors'
import type { CliRunResult } from './run'

type PatternKind = 'signed-out' | 'limit' | 'offline'

/** Ordered: first matching kind wins. Matched case-insensitively against diagnostic text. */
export const CLI_ERROR_PATTERNS: ReadonlyArray<{ kind: PatternKind; patterns: RegExp[]; statuses: number[] }> = [
  {
    kind: 'signed-out',
    patterns: [/\/login/i, /not logged in/i, /invalid api key/i, /oauth token/i, /authentication/i, /unauthorized/i],
    statuses: [401, 403]
  },
  {
    kind: 'limit',
    patterns: [/usage limit/i, /rate limit/i, /rate_limit/i, /limit reached/i, /quota/i, /overloaded/i],
    statuses: [429, 529]
  },
  {
    kind: 'offline',
    patterns: [
      /ENOTFOUND/i,
      /EAI_AGAIN/i,
      /ECONNREFUSED/i,
      /ECONNRESET/i,
      /ETIMEDOUT/i,
      /getaddrinfo/i,
      /connection error/i,
      /fetch failed/i,
      /network/i
    ],
    statuses: []
  }
]

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

function assistantText(ev: Record<string, unknown>): string {
  const message = ev.message
  if (!isRecord(message) || !Array.isArray(message.content)) return ''
  return message.content
    .map((c) => (isRecord(c) && typeof c.text === 'string' ? c.text : ''))
    .join('\n')
}

/** Gathers text and status used only for classification; never stored. */
function collectDiagnostics(run: CliRunResult): { text: string; status: number | null } {
  const parts: string[] = [run.diagnostics]
  let status: number | null = null
  for (const ev of run.events) {
    if (!isRecord(ev)) continue
    if (ev.type === 'result') {
      if (typeof ev.result === 'string') parts.push(ev.result)
      if (typeof ev.subtype === 'string') parts.push(ev.subtype)
      if (typeof ev.api_error_status === 'number') status = ev.api_error_status
    } else if (ev.type === 'assistant' && (ev.isApiErrorMessage === true || ev.is_api_error_message === true)) {
      parts.push(assistantText(ev))
    }
  }
  return { text: parts.join('\n'), status }
}

/**
 * Returns the failure kind, or null on success. `aborted` is not a CLI kind:
 * the adapter handles it before calling, so here it falls through to later steps.
 */
export function classifyCliFailure(run: CliRunResult): CliErrorKind | null {
  if (run.spawnError?.code === 'ENOENT') return 'cli-missing'
  if (run.spawnError) return 'cli-failed'
  if (run.timedOut) return 'timeout'
  const { text, status } = collectDiagnostics(run)
  for (const entry of CLI_ERROR_PATTERNS) {
    if ((status !== null && entry.statuses.includes(status)) || entry.patterns.some((p) => p.test(text))) {
      return entry.kind
    }
  }
  const errorResult = run.events.some((ev) => isRecord(ev) && ev.type === 'result' && ev.is_error === true)
  if ((run.exitCode !== null && run.exitCode !== 0) || errorResult) return 'cli-failed'
  return null
}
