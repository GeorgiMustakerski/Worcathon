import { describe, expect, it } from 'vitest'
import { SearchError, type SearchErrorKind } from '../../src/engine/cli/errors'

const MESSAGES: Record<SearchErrorKind, string> = {
  'cli-missing': 'Claude CLI not found',
  'signed-out': 'Claude CLI is signed out',
  limit: 'Usage or rate limit reached',
  timeout: 'Search timed out',
  offline: 'Network offline',
  'cli-failed': 'Claude CLI failed',
  'output-unparseable': 'Search output could not be read',
  cancelled: 'Search cancelled'
}

describe('SearchError carries no input', () => {
  for (const [kind, message] of Object.entries(MESSAGES)) {
    it(`${kind} has a fixed message`, () => {
      const e = new SearchError(kind as SearchErrorKind, 3)
      expect(e).toBeInstanceOf(Error)
      expect(e.name).toBe('SearchError')
      expect(e.kind).toBe(kind)
      expect(e.message).toBe(message)
      expect(e.exitCode).toBe(3)
      expect(JSON.parse(JSON.stringify(e))).toEqual({ kind, exitCode: 3 })
    })
  }

  it('defaults exitCode to null', () => {
    expect(new SearchError('timeout').exitCode).toBeNull()
  })
})
