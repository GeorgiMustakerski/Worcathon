import { z } from 'zod'
import { isHttpUrl, MAX_CLAIM_CHARS } from '../search'
import { mapScoreToBand } from './bands'
import { BANDS } from './types'

export const EvidenceSchema = z.strictObject({
  title: z.string(),
  url: z.string().refine(isHttpUrl, 'url must be http(s)'),
  excerpt: z.string(),
  publisher: z.string().optional(),
  publishedAt: z.string().optional(),
})

const publicShape = {
  claim: z.string().min(1).max(MAX_CLAIM_CHARS),
  label: z.enum(BANDS as [string, ...string[]]),
  explanation: z.string(),
  supporting: z.array(EvidenceSchema),
  contradicting: z.array(EvidenceSchema),
  limitations: z.array(z.string()),
  checkedAt: z.iso.datetime({ offset: true }),
}

export const VerificationResultSchema = z
  .strictObject({
    ...publicShape,
    score: z.number().int().min(0).max(10).nullable(),
  })
  .refine((r) => (r.score === null || (Number.isInteger(r.score) && r.score >= 0 && r.score <= 10)) && r.label === mapScoreToBand(r.score), {
    message: 'label must match score band',
    path: ['label'],
  })

export const PublicVerificationResultSchema = z.strictObject(publicShape)
