import { describe, expect, it } from 'vitest'
import { BAND_GLYPH, BAND_LABEL, EVIDENCE_CAPTION } from '../../../src/engine/contract/bands'
import { ERROR_STATES, checkErrorFrom } from '../../../src/engine/contract/errors'

const KINDS = [
  'cli-missing', 'signed-out', 'limit', 'timeout', 'offline', 'cli-failed',
  'output-unparseable', 'schema-invalid', 'cancelled', 'ocr-no-text',
  'shortcut-conflict', 'history-corrupt',
] as const

describe('ERROR_STATES', () => {
  it('has exactly one complete state per kind', () => {
    expect(Object.keys(ERROR_STATES).sort()).toEqual([...KINDS].sort())
    for (const k of KINDS) {
      const s = ERROR_STATES[k]
      expect(s.title).not.toBe('')
      expect(s.whatHappened).not.toBe('')
      expect(s.recovery).not.toBe('')
      expect(s.actions.length).toBeGreaterThanOrEqual(1)
    }
  })

  it('signed-out tells the user to sign in then Re-check', () => {
    expect(ERROR_STATES['signed-out'].recovery).toContain('Sign in with `claude`, then Re-check')
  })

  it('limit says nothing was saved and offers no retry', () => {
    expect(ERROR_STATES.limit.whatHappened).toContain('Nothing was saved')
    expect(ERROR_STATES.limit.actions).not.toContain('retry')
    expect(ERROR_STATES.limit.actions).not.toContain('retry-when-online')
  })

  it('never uses band words, caption or glyphs', () => {
    const banned = [...Object.values(BAND_LABEL), EVIDENCE_CAPTION]
    const glyphs = Object.values(BAND_GLYPH).filter((g) => g !== '')
    for (const k of KINDS) {
      const s = ERROR_STATES[k]
      const text = `${s.title} ${s.whatHappened} ${s.recovery}`
      for (const b of banned) expect(text).not.toContain(b)
      const words = text.split(/\s+/)
      for (const g of glyphs) expect(words).not.toContain(g)
    }
  })
})

describe('checkErrorFrom', () => {
  it('passes known kinds through with retryable flag', () => {
    for (const k of KINDS) {
      const e = Object.assign(new Error('x'), { kind: k })
      const r = checkErrorFrom(e)
      expect(Object.keys(r).sort()).toEqual(['kind', 'retryable'])
      expect(r.kind).toBe(k)
      expect(r.retryable).toBe(
        ['timeout', 'offline', 'cli-failed', 'output-unparseable', 'schema-invalid'].includes(k),
      )
    }
  })

  it('maps unknown input to cli-failed', () => {
    expect(checkErrorFrom(new Error('boom'))).toEqual({ kind: 'cli-failed', retryable: true })
    expect(checkErrorFrom('nope')).toEqual({ kind: 'cli-failed', retryable: true })
    expect(checkErrorFrom(Object.assign(new Error('x'), { kind: 'weird' })).kind).toBe('cli-failed')
    expect(checkErrorFrom({ kind: 'timeout' }).kind).toBe('cli-failed')
  })
})
