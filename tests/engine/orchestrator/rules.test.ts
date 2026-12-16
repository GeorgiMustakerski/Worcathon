import { describe, expect, it } from 'vitest'
import type { CitedEvidence, FilteredCitations } from '../../../src/engine/orchestrator/citations'
import { applyEvidenceRules } from '../../../src/engine/orchestrator/rules'

type Strength = CitedEvidence['strength']

function cite(strength: Strength, n = 1): CitedEvidence {
  return {
    strength,
    evidence: { title: `t${n}`, url: `https://example.com/${n}`, excerpt: 'x', publisher: 'p' }
  }
}

function filtered(supporting: CitedEvidence[], contradicting: CitedEvidence[]): FilteredCitations {
  return { supporting, contradicting, dropped: 0 }
}

describe('applyEvidenceRules', () => {
  it('rule 1: unverifiable claim is na', () => {
    expect(
      applyEvidenceRules({ verifiable: false, score: 8, filtered: filtered([cite('strong')], []) })
    ).toEqual({
      kind: 'na',
      limitation: 'Claude judged that this claim cannot be checked against published evidence.'
    })
  })

  it('rule 2: zero kept sources is na', () => {
    expect(
      applyEvidenceRules({ verifiable: true, score: 8, filtered: filtered([], []) })
    ).toEqual({
      kind: 'na',
      limitation: 'None of the retrieved sources could be used as evidence for this claim.'
    })
  })

  it('rule 3: one weak source is na', () => {
    expect(
      applyEvidenceRules({ verifiable: true, score: 8, filtered: filtered([cite('weak')], []) })
    ).toEqual({ kind: 'na', limitation: 'Only one weak source was found.' })
  })

  it('rule 4: null with real evidence both sides is inconsistent', () => {
    expect(
      applyEvidenceRules({
        verifiable: true,
        score: null,
        filtered: filtered([cite('strong', 1)], [cite('moderate', 2)])
      })
    ).toEqual({ kind: 'inconsistent', reason: 'null-with-both-sides' })
  })

  it('rule 4: null otherwise is na', () => {
    expect(
      applyEvidenceRules({
        verifiable: true,
        score: null,
        filtered: filtered([cite('strong', 1)], [cite('weak', 2)])
      })
    ).toEqual({ kind: 'na', limitation: 'The evidence was not strong enough to judge the claim.' })
  })

  it('rule 5: score 5 with real both sides is scored', () => {
    expect(
      applyEvidenceRules({
        verifiable: true,
        score: 5,
        filtered: filtered([cite('strong', 1)], [cite('moderate', 2)])
      })
    ).toEqual({ kind: 'scored', score: 5 })
  })

  it('rule 5: score 5 with only weak on one side is na', () => {
    expect(
      applyEvidenceRules({
        verifiable: true,
        score: 5,
        filtered: filtered([cite('strong', 1)], [cite('weak', 2)])
      })
    ).toEqual({
      kind: 'na',
      limitation: 'The evidence on one or both sides was too weak to call it mixed.'
    })
  })

  it('rule 6: score 8 with no supporting is inconsistent', () => {
    expect(
      applyEvidenceRules({
        verifiable: true,
        score: 8,
        filtered: filtered([], [cite('strong')])
      })
    ).toEqual({ kind: 'inconsistent', reason: 'direction-without-sources' })
  })

  it('rule 6: score 2 with no contradicting is inconsistent', () => {
    expect(
      applyEvidenceRules({ verifiable: true, score: 2, filtered: filtered([cite('strong')], []) })
    ).toEqual({ kind: 'inconsistent', reason: 'direction-without-sources' })
  })

  it('rule 7: one strong source with score 8 is scored', () => {
    expect(
      applyEvidenceRules({ verifiable: true, score: 8, filtered: filtered([cite('strong')], []) })
    ).toEqual({ kind: 'scored', score: 8 })
  })
})
