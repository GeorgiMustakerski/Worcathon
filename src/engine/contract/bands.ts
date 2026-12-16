import type { Band, VerificationResult } from './types'

export function mapScoreToBand(score: number | null): Band {
  if (score === null) return 'na'
  if (!Number.isInteger(score) || score < 0 || score > 10) {
    throw new RangeError('score must be an integer 0..10 or null')
  }
  if (score <= 2) return 'strong-against'
  if (score <= 4) return 'against'
  if (score === 5) return 'mixed'
  if (score <= 7) return 'toward'
  return 'strong-for'
}

export const BAND_GLYPH: Readonly<Record<Band, string>> = {
  'strong-against': '--',
  against: '-',
  mixed: '~',
  toward: '+',
  'strong-for': '++',
  na: '',
}

export const BAND_LABEL: Readonly<Record<Band, string>> = {
  'strong-against': 'Strongly contradicted',
  against: 'Leans against',
  mixed: 'Mixed evidence',
  toward: 'Leans toward',
  'strong-for': 'Strongly supported',
  na: 'Not enough evidence',
}

export const EVIDENCE_CAPTION = 'Evidence support, not probability of truth'

export type EvidenceSide = 'supporting' | 'contradicting'

export function sourceCountLine(side: EvidenceSide, n: number): string {
  const noun = n === 1 ? 'source' : 'sources'
  return side === 'supporting'
    ? `++ Supporting: ${n} ${noun}`
    : `-- Contradicting: ${n} ${noun}`
}

export function emptySideText(side: EvidenceSide): string {
  return `No ${side} sources found`
}

const POPUP_MAX = 160

export function popupSentence(r: Pick<VerificationResult, 'explanation'>): string {
  const text = r.explanation.trim()
  const m = /[.!?](?=\s|$)/.exec(text)
  const sentence = (m ? text.slice(0, m.index + 1) : text).trim()
  if (sentence.length <= POPUP_MAX) return sentence
  const cut = sentence.slice(0, POPUP_MAX - 1)
  const lastSpace = cut.lastIndexOf(' ')
  const base = lastSpace > 0 ? cut.slice(0, lastSpace) : cut
  return `${base.replace(/[\s.,;:!?]+$/, '')}…`
}
