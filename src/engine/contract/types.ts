export type Band = 'strong-against' | 'against' | 'mixed' | 'toward' | 'strong-for' | 'na'

export const BANDS: readonly Band[] = [
  'strong-against',
  'against',
  'mixed',
  'toward',
  'strong-for',
  'na',
]

/** `excerpt === ''` means title only. `publisher`/`publishedAt` are omitted when unknown. */
export interface Evidence {
  title: string
  url: string
  excerpt: string
  publisher?: string
  publishedAt?: string
}

export interface VerificationResult {
  claim: string
  score: number | null
  label: Band
  explanation: string
  supporting: Evidence[]
  contradicting: Evidence[]
  limitations: string[]
  checkedAt: string
}

export type PublicVerificationResult = Omit<VerificationResult, 'score'>

export function toPublicResult(r: VerificationResult): PublicVerificationResult {
  const rest: Partial<VerificationResult> = { ...r }
  delete rest.score
  return rest as PublicVerificationResult
}
