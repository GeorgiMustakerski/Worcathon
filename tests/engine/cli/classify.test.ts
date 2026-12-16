import { describe, expect, it } from 'vitest'
import { classifyCliFailure } from '../../../src/engine/cli/classify'
import type { CliRunResult } from '../../../src/engine/cli/run'

function run(over: Partial<CliRunResult> = {}): CliRunResult {
  return {
    exitCode: 0,
    spawnError: null,
    timedOut: false,
    aborted: false,
    outputTooLarge: false,
    events: [],
    parseErrors: 0,
    diagnostics: '',
    durationMs: 10,
    ...over
  }
}

const resultEvent = (o: Record<string, unknown>): unknown => ({ type: 'result', ...o })

describe('classifyCliFailure', () => {
  it('ENOENT -> cli-missing', () => {
    expect(classifyCliFailure(run({ exitCode: null, spawnError: { code: 'ENOENT' } }))).toBe('cli-missing')
  })

  it('timedOut -> timeout', () => {
    expect(classifyCliFailure(run({ exitCode: null, timedOut: true }))).toBe('timeout')
  })

  it('a timeout wins over text signals', () => {
    expect(classifyCliFailure(run({ timedOut: true, diagnostics: 'Not logged in' }))).toBe('timeout')
  })

  it('"Not logged in" text -> signed-out', () => {
    const ev = resultEvent({ is_error: true, result: 'Not logged in · Please run /login' })
    expect(classifyCliFailure(run({ exitCode: 1, events: [ev] }))).toBe('signed-out')
  })

  it('api_error_status 401 -> signed-out', () => {
    const ev = resultEvent({ is_error: true, api_error_status: 401, result: 'x' })
    expect(classifyCliFailure(run({ exitCode: 1, events: [ev] }))).toBe('signed-out')
  })

  it('usage limit text -> limit', () => {
    const ev = resultEvent({ is_error: true, result: 'Claude AI usage limit reached' })
    expect(classifyCliFailure(run({ exitCode: 1, events: [ev] }))).toBe('limit')
  })

  it('api_error_status 429 -> limit', () => {
    const ev = resultEvent({ is_error: true, api_error_status: 429 })
    expect(classifyCliFailure(run({ exitCode: 1, events: [ev] }))).toBe('limit')
  })

  it('getaddrinfo ENOTFOUND in stderr -> offline', () => {
    expect(
      classifyCliFailure(run({ exitCode: 1, diagnostics: 'getaddrinfo ENOTFOUND api.anthropic.com' }))
    ).toBe('offline')
  })

  it('API-error assistant message text is classified', () => {
    const ev = { type: 'assistant', isApiErrorMessage: true, message: { content: [{ type: 'text', text: 'Invalid API key' }] } }
    expect(classifyCliFailure(run({ exitCode: 1, events: [ev] }))).toBe('signed-out')
  })

  it('exit 1 with unknown text -> cli-failed', () => {
    expect(classifyCliFailure(run({ exitCode: 1, diagnostics: 'boom' }))).toBe('cli-failed')
  })

  it('is_error result with exit 0 -> cli-failed', () => {
    expect(classifyCliFailure(run({ events: [resultEvent({ is_error: true, result: 'weird' })] }))).toBe('cli-failed')
  })

  it('exit 0 normal result -> null', () => {
    expect(classifyCliFailure(run({ events: [resultEvent({ is_error: false, result: 'done' })] }))).toBeNull()
  })

  it('signed-out wins over offline when both appear', () => {
    expect(classifyCliFailure(run({ exitCode: 1, diagnostics: 'Not logged in; network ECONNRESET' }))).toBe('signed-out')
  })

  it('aborted falls through to later steps', () => {
    expect(classifyCliFailure(run({ exitCode: 1, aborted: true }))).toBe('cli-failed')
    expect(classifyCliFailure(run({ aborted: true }))).toBeNull()
  })
})
