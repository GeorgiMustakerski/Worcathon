export type CliErrorKind =
  | 'cli-missing'
  | 'signed-out'
  | 'limit'
  | 'timeout'
  | 'offline'
  | 'cli-failed'
export type SearchErrorKind = CliErrorKind | 'output-unparseable' | 'cancelled'

const MESSAGES: Record<SearchErrorKind, string> = {
  'cli-missing': 'Claude CLI not found',
  'signed-out': 'Claude CLI is signed out',
  limit: 'Usage or rate limit reached',
  timeout: 'Search timed out',
  offline: 'Network offline',
  'cli-failed': 'Claude CLI failed',
  'output-unparseable': 'Search output could not be read',
  cancelled: 'Search cancelled'
}

export class SearchError extends Error {
  readonly kind: SearchErrorKind
  readonly exitCode: number | null

  constructor(kind: SearchErrorKind, exitCode: number | null = null) {
    super(MESSAGES[kind])
    this.name = 'SearchError'
    this.kind = kind
    this.exitCode = exitCode
  }

  toJSON(): { kind: SearchErrorKind; exitCode: number | null } {
    return { kind: this.kind, exitCode: this.exitCode }
  }
}
