import type { CitedEvidence, FilteredCitations } from './citations'

export type RuleOutcome =
  | { kind: 'scored'; score: number }
  | { kind: 'na'; limitation: string }
  | { kind: 'inconsistent'; reason: 'null-with-both-sides' | 'direction-without-sources' }

export interface EvidenceRuleInput {
  verifiable: boolean
  score: number | null
  filtered: FilteredCitations
}

const real = (side: readonly CitedEvidence[]): number =>
  side.filter((c) => c.strength !== 'weak').length

const na = (limitation: string): RuleOutcome => ({ kind: 'na', limitation })

export function applyEvidenceRules(input: EvidenceRuleInput): RuleOutcome {
  const { verifiable, score, filtered } = input
  const { supporting, contradicting } = filtered
  const all = [...supporting, ...contradicting]

  if (!verifiable) {
    return na('Claude judged that this claim cannot be checked against published evidence.')
  }
  if (all.length === 0) {
    return na('None of the retrieved sources could be used as evidence for this claim.')
  }
  if (all.length === 1 && all[0]?.strength === 'weak') {
    return na('Only one weak source was found.')
  }

  const realBoth = real(supporting) >= 1 && real(contradicting) >= 1

  if (score === null) {
    if (realBoth) return { kind: 'inconsistent', reason: 'null-with-both-sides' }
    return na('The evidence was not strong enough to judge the claim.')
  }
  if (score === 5) {
    if (realBoth) return { kind: 'scored', score }
    return na('The evidence on one or both sides was too weak to call it mixed.')
  }
  if (score >= 6 && supporting.length < 1) {
    return { kind: 'inconsistent', reason: 'direction-without-sources' }
  }
  if (score <= 4 && contradicting.length < 1) {
    return { kind: 'inconsistent', reason: 'direction-without-sources' }
  }
  return { kind: 'scored', score }
}
