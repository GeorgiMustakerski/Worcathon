export type CheckErrorKind =
  | 'cli-missing'
  | 'signed-out'
  | 'limit'
  | 'timeout'
  | 'offline'
  | 'cli-failed'
  | 'output-unparseable'
  | 'schema-invalid'
  | 'cancelled'
  | 'ocr-no-text'
  | 'shortcut-conflict'
  | 'history-corrupt'

export type RecoveryAction =
  | 'retry'
  | 'retry-when-online'
  | 'recheck'
  | 'open-help'
  | 'edit-claim'
  | 'recapture'
  | 'choose-shortcut'
  | 'dismiss'

export interface CheckError {
  readonly kind: CheckErrorKind
  readonly retryable: boolean
}

export interface ErrorState {
  title: string
  whatHappened: string
  recovery: string
  actions: readonly RecoveryAction[]
}

export const ERROR_STATES: Readonly<Record<CheckErrorKind, ErrorState>> = {
  'cli-missing': {
    title: 'Claude CLI not found',
    whatHappened: 'CHECKFY could not find the Claude CLI on this PC.',
    recovery: 'Install the Claude CLI (see Help & Support for the install link), then Re-check.',
    actions: ['open-help', 'recheck'],
  },
  'signed-out': {
    title: 'Claude CLI is signed out',
    whatHappened: 'The Claude CLI is not signed in.',
    recovery: 'Sign in with `claude`, then Re-check.',
    actions: ['open-help', 'recheck'],
  },
  limit: {
    title: 'Usage limit reached',
    whatHappened: "Your Claude plan's usage or rate limit was reached. Nothing was saved as a result.",
    recovery: 'Try again later.',
    actions: ['dismiss'],
  },
  timeout: {
    title: 'The check took too long',
    whatHappened: 'Claude did not answer in time.',
    recovery: 'Retry.',
    actions: ['retry', 'dismiss'],
  },
  offline: {
    title: 'You appear to be offline',
    whatHappened: 'CHECKFY could not reach the network.',
    recovery: 'Retry when you are online.',
    actions: ['retry-when-online', 'dismiss'],
  },
  'cli-failed': {
    title: 'Claude CLI failed',
    whatHappened: 'The Claude CLI stopped with an error.',
    recovery: 'Retry. If it keeps failing, see Help & Support.',
    actions: ['retry', 'open-help'],
  },
  'output-unparseable': {
    title: 'Search results could not be read',
    whatHappened:
      'The Claude CLI answered in a form CHECKFY does not recognise. It may have been updated.',
    recovery: 'Retry. If it keeps failing, see Help & Support.',
    actions: ['retry', 'open-help'],
  },
  'schema-invalid': {
    title: 'The answer could not be used',
    whatHappened: "Claude's answer did not match the expected format, so no category is shown.",
    recovery: 'Retry.',
    actions: ['retry', 'dismiss'],
  },
  cancelled: {
    title: 'Check cancelled',
    whatHappened: 'The check was stopped. Nothing was saved.',
    recovery: 'Start a new check when you are ready.',
    actions: ['dismiss'],
  },
  'ocr-no-text': {
    title: 'No text found',
    whatHappened: 'No text was found in the captured area.',
    recovery: 'Type the claim by hand, or capture again.',
    actions: ['edit-claim', 'recapture'],
  },
  'shortcut-conflict': {
    title: 'Shortcut is in use',
    whatHappened: 'Another app already uses this shortcut.',
    recovery: 'Choose another shortcut in Settings.',
    actions: ['choose-shortcut'],
  },
  'history-corrupt': {
    title: 'History was reset',
    whatHappened: 'The history file could not be read. It was set aside and a new one was started.',
    recovery: 'Your earlier checks are in the set-aside file.',
    actions: ['dismiss'],
  },
}

const RETRYABLE: ReadonlySet<CheckErrorKind> = new Set<CheckErrorKind>([
  'timeout',
  'offline',
  'cli-failed',
  'output-unparseable',
  'schema-invalid',
])

function isCheckErrorKind(v: unknown): v is CheckErrorKind {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(ERROR_STATES, v)
}

export function checkErrorFrom(e: unknown): CheckError {
  const kind: CheckErrorKind =
    e instanceof Error && isCheckErrorKind((e as { kind?: unknown }).kind)
      ? (e as unknown as { kind: CheckErrorKind }).kind
      : 'cli-failed'
  return { kind, retryable: RETRYABLE.has(kind) }
}
