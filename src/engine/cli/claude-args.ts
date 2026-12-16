/** Mirrors `command` in spike/spike-result.json (minus the `claude` binary). */
export const CLAUDE_SEARCH_ARGS: readonly string[] = [
  '-p',
  '--tools',
  'WebSearch',
  '--output-format',
  'stream-json',
  '--verbose',
  '--no-session-persistence',
  '--strict-mcp-config',
  '--allowedTools',
  'WebSearch'
]
