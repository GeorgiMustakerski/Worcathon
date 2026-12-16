import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CLAUDE_SEARCH_ARGS } from '../../../src/engine/cli/claude-args'
import { PINNED_CLI_VERSION } from '../../../src/engine/cli/pinned-version'

const root = resolve(__dirname, '../../..')
const spike = JSON.parse(readFileSync(resolve(root, 'spike/spike-result.json'), 'utf8'))

describe('CLAUDE_SEARCH_ARGS', () => {
  it('equals the spike command without the binary', () => {
    expect([...CLAUDE_SEARCH_ARGS]).toEqual(spike.command.slice(1))
  })
  it('restricts tools to WebSearch with streaming output', () => {
    const a = CLAUDE_SEARCH_ARGS
    expect(a[a.indexOf('--tools') + 1]).toBe('WebSearch')
    expect(a).toContain('stream-json')
    expect(a).toContain('--verbose')
  })
  it('has no dangerous or extra tools', () => {
    const joined = CLAUDE_SEARCH_ARGS.join(' ')
    expect(joined).not.toContain('--dangerously-skip-permissions')
    expect(joined).not.toContain('Bash')
    expect(joined).not.toContain('WebFetch')
    expect(CLAUDE_SEARCH_ARGS).not.toContain('')
  })
  it('pins the recorded CLI version', () => {
    expect(PINNED_CLI_VERSION).toBe(spike.cliVersion)
  })
})
