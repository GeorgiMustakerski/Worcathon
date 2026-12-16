import { describe, expect, it } from 'vitest'
import { JUDGE_JSON_SCHEMA, JudgeOutputSchema, TRIAGE_JSON_SCHEMA, TriageOutputSchema } from '../../../src/engine/model/schemas'

const good = {
  verifiable: true,
  assessments: [{ url: 'https://a.example/x', stance: 'supports', strength: 'strong' }],
  score: 8,
  explanation: 'Fine.',
  limitations: ['one']
}

function objectsOf(node: unknown, out: Array<Record<string, unknown>> = []): Array<Record<string, unknown>> {
  if (Array.isArray(node)) node.forEach((n) => objectsOf(n, out))
  else if (typeof node === 'object' && node !== null) {
    const o = node as Record<string, unknown>
    if (o.type === 'object') out.push(o)
    Object.values(o).forEach((v) => objectsOf(v, out))
  }
  return out
}

describe('model JSON schemas', () => {
  it('are strict at every object level', () => {
    for (const s of [TRIAGE_JSON_SCHEMA, JUDGE_JSON_SCHEMA]) {
      const objs = objectsOf(JSON.parse(s))
      expect(objs.length).toBeGreaterThan(0)
      for (const o of objs) expect(o.additionalProperties).toBe(false)
    }
  })
  it('types score as integer or null', () => {
    const j = JSON.parse(JUDGE_JSON_SCHEMA)
    expect(j.properties.score.type).toEqual(['integer', 'null'])
  })
})

describe('zod schemas', () => {
  it('accepts a good output and null score', () => {
    expect(JudgeOutputSchema.safeParse(good).success).toBe(true)
    expect(JudgeOutputSchema.safeParse({ ...good, score: null }).success).toBe(true)
    expect(TriageOutputSchema.safeParse({ verifiable: false, reason: 'opinion' }).success).toBe(true)
  })
  it('rejects a label key', () => {
    expect(JudgeOutputSchema.safeParse({ ...good, label: 'True' }).success).toBe(false)
  })
  it('rejects bad scores', () => {
    for (const score of [11, -1, 5.5]) expect(JudgeOutputSchema.safeParse({ ...good, score }).success).toBe(false)
  })
  it('enforces size limits', () => {
    const a = good.assessments[0]!
    expect(JudgeOutputSchema.safeParse({ ...good, assessments: Array(26).fill(a) }).success).toBe(false)
    expect(JudgeOutputSchema.safeParse({ ...good, explanation: 'x'.repeat(1501) }).success).toBe(false)
    expect(JudgeOutputSchema.safeParse({ ...good, explanation: '' }).success).toBe(false)
    expect(JudgeOutputSchema.safeParse({ ...good, limitations: Array(7).fill('x') }).success).toBe(false)
  })
})
