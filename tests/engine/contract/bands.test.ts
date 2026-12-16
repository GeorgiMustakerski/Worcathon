import { describe, expect, it } from 'vitest'
import {
  BAND_GLYPH,
  BAND_LABEL,
  EVIDENCE_CAPTION,
  emptySideText,
  mapScoreToBand,
  popupSentence,
  sourceCountLine,
} from '../../../src/engine/contract/bands'
import { BANDS } from '../../../src/engine/contract/types'

describe('mapScoreToBand', () => {
  const expected = [
    'strong-against', 'strong-against', 'strong-against',
    'against', 'against',
    'mixed',
    'toward', 'toward',
    'strong-for', 'strong-for', 'strong-for',
  ]
  it.each(expected.map((b, i) => [i, b] as const))('maps %i to %s', (s, b) => {
    expect(mapScoreToBand(s)).toBe(b)
  })
  it('maps null to na', () => {
    expect(mapScoreToBand(null)).toBe('na')
  })
  it.each([-1, 11, 5.5, NaN])('rejects %s', (s) => {
    expect(() => mapScoreToBand(s)).toThrow(RangeError)
  })
})

describe('band words', () => {
  it('has glyph and label for every band', () => {
    expect(BANDS.map((b) => BAND_GLYPH[b])).toEqual(['--', '-', '~', '+', '++', ''])
    expect(BANDS.map((b) => BAND_LABEL[b])).toEqual([
      'Strongly contradicted', 'Leans against', 'Mixed evidence',
      'Leans toward', 'Strongly supported', 'Not enough evidence',
    ])
  })
  it('has the caption', () => {
    expect(EVIDENCE_CAPTION).toBe('Evidence support, not probability of truth')
  })
  it('formats source count lines', () => {
    expect(sourceCountLine('supporting', 1)).toBe('++ Supporting: 1 source')
    expect(sourceCountLine('supporting', 0)).toBe('++ Supporting: 0 sources')
    expect(sourceCountLine('contradicting', 3)).toBe('-- Contradicting: 3 sources')
  })
  it('formats empty side text', () => {
    expect(emptySideText('supporting')).toBe('No supporting sources found')
    expect(emptySideText('contradicting')).toBe('No contradicting sources found')
  })
})

describe('popupSentence', () => {
  it('takes the first sentence', () => {
    expect(popupSentence({ explanation: 'First one. Second one.' })).toBe('First one.')
    expect(popupSentence({ explanation: 'Is it? Yes.' })).toBe('Is it?')
    expect(popupSentence({ explanation: '  Only one  ' })).toBe('Only one')
  })
  it('cuts long text on a word boundary', () => {
    const out = popupSentence({ explanation: 'word '.repeat(100).trim() })
    expect(out.endsWith('…')).toBe(true)
    expect(out.length).toBeLessThanOrEqual(160)
    expect(out).toMatch(/word…$/)
  })
})
