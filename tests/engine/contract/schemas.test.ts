import { describe, expect, it } from 'vitest'
import {
  PublicVerificationResultSchema,
  VerificationResultSchema,
} from '../../../src/engine/contract/schemas'
import { toPublicResult, type VerificationResult } from '../../../src/engine/contract/types'

const valid = (): VerificationResult => ({
  claim: 'The sky is blue',
  score: 9,
  label: 'strong-for',
  explanation: 'Sources agree.',
  supporting: [{ title: 'T', url: 'https://example.com/a', excerpt: '', publisher: 'example.com' }],
  contradicting: [],
  limitations: [],
  checkedAt: '2026-12-16T10:00:00.000Z',
})

describe('VerificationResultSchema', () => {
  it('accepts a valid result', () => {
    expect(VerificationResultSchema.safeParse(valid()).success).toBe(true)
    expect(VerificationResultSchema.safeParse({ ...valid(), score: null, label: 'na' }).success).toBe(true)
  })
  it('rejects label not matching score', () => {
    expect(VerificationResultSchema.safeParse({ ...valid(), label: 'against' }).success).toBe(false)
  })
  it.each([5.5, 11])('rejects score %s', (score) => {
    expect(VerificationResultSchema.safeParse({ ...valid(), score }).success).toBe(false)
  })
  it('rejects non-http evidence url', () => {
    const r = valid()
    r.supporting[0]!.url = 'ftp://example.com/x'
    expect(VerificationResultSchema.safeParse(r).success).toBe(false)
  })
  it('rejects extra keys', () => {
    expect(VerificationResultSchema.safeParse({ ...valid(), extra: 1 }).success).toBe(false)
  })
  it('rejects bad claim and date', () => {
    expect(VerificationResultSchema.safeParse({ ...valid(), claim: '' }).success).toBe(false)
    expect(VerificationResultSchema.safeParse({ ...valid(), claim: 'a'.repeat(2001) }).success).toBe(false)
    expect(VerificationResultSchema.safeParse({ ...valid(), checkedAt: 'yesterday' }).success).toBe(false)
  })
})

describe('public result', () => {
  it('rejects a score key', () => {
    const rest: Partial<VerificationResult> = valid()
    delete rest.score
    expect(PublicVerificationResultSchema.safeParse(rest).success).toBe(true)
    expect(PublicVerificationResultSchema.safeParse({ ...rest, score: 9 }).success).toBe(false)
  })
  it('toPublicResult drops score', () => {
    const p = toPublicResult(valid())
    expect('score' in p).toBe(false)
    expect(PublicVerificationResultSchema.safeParse(p).success).toBe(true)
  })
})
