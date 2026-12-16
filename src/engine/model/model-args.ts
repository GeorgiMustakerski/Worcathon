/** Argv for a tools-off, schema-constrained, stateless Claude CLI call. The claim never goes here. */
export function claudeModelArgs(jsonSchema: string): readonly string[] {
  return [
    '-p',
    '--tools',
    '',
    '--output-format',
    'json',
    '--json-schema',
    jsonSchema,
    '--no-session-persistence',
    '--strict-mcp-config'
  ]
}
