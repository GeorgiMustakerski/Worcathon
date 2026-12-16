import type { CliErrorKind } from '../cli/errors'

export type TriageReason = 'verifiable' | 'opinion' | 'prediction' | 'too-vague' | 'not-factual' | 'other'

export interface TriageOutput {
  verifiable: boolean
  reason: TriageReason
}

export interface JudgeSource {
  url: string
  title: string
  publisher: string
  publishedAt: string | null
  /** '' means title only. */
  excerpt: string
}

export type Stance = 'supports' | 'contradicts' | 'irrelevant'
export type Strength = 'strong' | 'moderate' | 'weak'

export interface JudgeOutput {
  verifiable: boolean
  assessments: Array<{ url: string; stance: Stance; strength: Strength }>
  score: number | null
  explanation: string
  limitations: string[]
}

export type ModelErrorKind = CliErrorKind | 'schema-invalid' | 'cancelled'

const MESSAGES: Record<ModelErrorKind, string> = {
  'cli-missing': 'Claude CLI not found',
  'signed-out': 'Claude CLI is signed out',
  limit: 'Usage or rate limit reached',
  timeout: 'Model call timed out',
  offline: 'Network offline',
  'cli-failed': 'Claude CLI failed',
  'schema-invalid': 'Model output did not match the expected format',
  cancelled: 'Model call cancelled'
}

export class ModelError extends Error {
  readonly kind: ModelErrorKind
  readonly exitCode: number | null

  constructor(kind: ModelErrorKind, exitCode: number | null = null) {
    super(MESSAGES[kind])
    this.name = 'ModelError'
    this.kind = kind
    this.exitCode = exitCode
  }
}

export interface ModelOptions {
  signal?: AbortSignal
  timeoutMs?: number
}

export interface ModelAdapter {
  readonly id: 'claude-cli'
  triage(claim: string, opts?: ModelOptions): Promise<TriageOutput>
  judge(claim: string, sources: readonly JudgeSource[], opts?: ModelOptions): Promise<JudgeOutput>
}
