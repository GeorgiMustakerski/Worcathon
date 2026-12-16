import { describe, expect, it } from 'vitest'
import { claudeModelArgs } from '../../../src/engine/model/model-args'

describe('claudeModelArgs', () => {
  const args = claudeModelArgs('{"type":"object"}')
  it('turns tools off with an empty argv element', () => {
    expect(args[args.indexOf('--tools') + 1]).toBe('')
  })
  it('asks for json output and a schema', () => {
    expect(args[args.indexOf('--output-format') + 1]).toBe('json')
    expect(args[args.indexOf('--json-schema') + 1]).toBe('{"type":"object"}')
  })
  it('has no tool or permission flags', () => {
    for (const bad of ['WebSearch', 'WebFetch', 'Bash', '--allowedTools', '--dangerously-skip-permissions']) {
      expect(args).not.toContain(bad)
    }
  })
})
