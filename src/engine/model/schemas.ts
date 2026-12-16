import { z } from 'zod'

export const TriageOutputSchema = z.strictObject({
  verifiable: z.boolean(),
  reason: z.enum(['verifiable', 'opinion', 'prediction', 'too-vague', 'not-factual', 'other'])
})

export const JudgeOutputSchema = z.strictObject({
  verifiable: z.boolean(),
  assessments: z
    .array(
      z.strictObject({
        url: z.string().max(2048),
        stance: z.enum(['supports', 'contradicts', 'irrelevant']),
        strength: z.enum(['strong', 'moderate', 'weak'])
      })
    )
    .max(25),
  score: z.number().int().min(0).max(10).nullable(),
  explanation: z.string().min(1).max(1500),
  limitations: z.array(z.string().max(300)).max(6)
})

/** Collapses `anyOf: [{type: X, ...}, {type: 'null'}]` into `{type: [X, 'null'], ...}`. */
function collapseNullable(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(collapseNullable)
  if (typeof node !== 'object' || node === null) return node
  const obj = node as Record<string, unknown>
  const any = obj.anyOf
  if (Array.isArray(any) && any.length === 2) {
    const nul = any.findIndex((a) => (a as { type?: unknown }).type === 'null')
    const other = any[1 - nul] as Record<string, unknown> | undefined
    if (nul >= 0 && other && typeof other.type === 'string') {
      const rest = { ...obj }
      delete rest.anyOf
      return collapseNullable({ ...rest, ...other, type: [other.type, 'null'] })
    }
  }
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, collapseNullable(v)]))
}

function toJsonSchema(schema: z.ZodType): string {
  return JSON.stringify(collapseNullable(z.toJSONSchema(schema, { target: 'draft-7' })))
}

export const TRIAGE_JSON_SCHEMA = toJsonSchema(TriageOutputSchema)
export const JUDGE_JSON_SCHEMA = toJsonSchema(JudgeOutputSchema)
