// Spike-only: turns the live spike runs into a PASS/FAIL/BLOCKED verdict and a Markdown report.

import type { RawShape, SpikeExtraction } from './extract'

export type SpikeStatus = 'PASS' | 'FAIL' | 'BLOCKED'

export interface SpikeClaimRun {
  id: string
  exitCode: number | null
  timedOut: boolean
  durationMs: number
  extraction: SpikeExtraction
  stderrClass: 'none' | 'not-signed-in' | 'limit' | 'offline' | 'other'
  fixture: string
  stderrExcerpt?: string | undefined
}

export interface SpikeResult {
  status: SpikeStatus
  reason: string
  recordedAt: string
  cliVersion: string
  cliResolvedAs: 'exe' | 'npm-cmd-shim' | 'other'
  command: string[]
  neededAllowedTools: boolean
  initTools: string[] | null
  resultShape: RawShape
  excerpts: 'present' | 'partial' | 'absent'
  excerptFields: string[]
  modelSummaryPresent: boolean
  publishedField: string | null
  claims: Array<{
    id: string
    exitCode: number | null
    timedOut: boolean
    durationMs: number
    resultCount: number
    fixture: string
    stderrClass?: SpikeClaimRun['stderrClass']
    stderrExcerpt?: string | undefined
  }>
}

const FORBIDDEN_TOOLS = ['Bash', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep', 'WebFetch', 'Task', 'Agent']

const SHAPE_PATHS: Record<RawShape, string> = {
  tool_use_result: 'user event → tool_use_result.results[].content[] → { title, url }',
  tool_result_links: 'user event → message.content[] (type tool_result) → text "Links: [{ title, url }, ...]"',
  web_search_tool_result: 'user or assistant event → message.content[] (type web_search_tool_result) → content[] (type web_search_result) → { title, url }',
  none: 'no raw tool result held search results'
}

export function decideSpikeStatus(input: {
  cliFound: boolean
  cliVersion: string | null
  runs: SpikeClaimRun[]
}): Pick<SpikeResult, 'status' | 'reason'> {
  if (!input.cliFound) {
    return { status: 'BLOCKED', reason: 'Install the Claude CLI, then rerun `npm run spike:live`' }
  }
  const { runs } = input
  const launchFailed = runs.length > 0 && runs.every((r) => r.exitCode === null && !r.timedOut)
  if (input.cliVersion === null || launchFailed) {
    const err = runs.find((r) => r.stderrExcerpt)?.stderrExcerpt ?? 'no version output'
    return {
      status: 'BLOCKED',
      reason: `The Claude CLI could not be started (${err}); check the install, then rerun \`npm run spike:live\``
    }
  }
  const signedOut = runs.filter((r) => r.stderrClass === 'not-signed-in').length
  const limited = runs.filter((r) => r.stderrClass === 'limit').length
  if (signedOut + limited >= 2) {
    return signedOut >= limited
      ? { status: 'BLOCKED', reason: 'Sign in with `claude`, then rerun `npm run spike:live`' }
      : { status: 'BLOCKED', reason: 'Usage limit reached; rerun later' }
  }

  const withResults = runs.filter((r) => r.extraction.results.length >= 1)
  if (withResults.length < 2) {
    return {
      status: 'FAIL',
      reason:
        withResults.length === 0
          ? 'No raw tool result held search results; URLs appeared only in model text'
          : `Only ${withResults.length} of 3 claims returned titles and URLs in raw tool results`
    }
  }

  const tools = runs.map((r) => r.extraction.initTools).find((t) => t !== null) ?? null
  if (tools === null) {
    return { status: 'FAIL', reason: 'The CLI init event listed no tools, so the tool set could not be checked' }
  }
  if (!tools.includes('WebSearch')) {
    return { status: 'FAIL', reason: 'The CLI did not expose WebSearch' }
  }
  const extra = FORBIDDEN_TOOLS.filter((t) => tools.includes(t))
  if (extra.length > 0) {
    return { status: 'FAIL', reason: `The CLI exposed tools beyond WebSearch: ${extra.join(', ')}` }
  }

  const shapes = new Set(withResults.flatMap((r) => r.extraction.results.map((x) => x.shape)))
  if (shapes.size > 1) {
    return { status: 'FAIL', reason: `Runs returned results in different raw shapes: ${[...shapes].join(', ')}` }
  }
  return { status: 'PASS', reason: `${withResults.length} of 3 claims returned titles and URLs in one raw shape` }
}

export function renderSpikeReport(result: SpikeResult): string {
  const lines: string[] = []
  lines.push('# CLI search spike report', '')
  lines.push(`**Verdict: ${result.status}** — ${result.reason}`, '')
  lines.push(`- Recorded at: ${result.recordedAt}`)
  lines.push(`- CLI version: ${result.cliVersion}`)
  lines.push(`- CLI resolved as: ${result.cliResolvedAs}`)
  lines.push(`- Command: \`${result.command.join(' ')}\``)
  lines.push(`- \`--allowedTools WebSearch\` needed: ${result.neededAllowedTools ? 'yes' : 'no'}`)
  lines.push(`- Init tools: ${result.initTools === null ? 'unknown' : result.initTools.join(', ')}`, '')

  lines.push('## Claims', '')
  lines.push('| id | exit code | duration ms | results | stderr class | fixture |')
  lines.push('| --- | --- | --- | --- | --- | --- |')
  for (const c of result.claims) {
    lines.push(
      `| ${c.id} | ${c.exitCode ?? 'none'} | ${c.durationMs} | ${c.resultCount} | ${c.stderrClass ?? 'none'} | ${c.fixture} |`
    )
  }
  for (const c of result.claims) {
    if (c.stderrExcerpt) lines.push('', `Stderr (${c.id}): \`${c.stderrExcerpt.replace(/[`\r\n]+/g, ' ')}\``)
  }
  lines.push('')

  lines.push('## Raw shape', '')
  lines.push(`- Shape: \`${result.resultShape}\``)
  lines.push(`- Path to fields: ${SHAPE_PATHS[result.resultShape]}`, '')

  lines.push('## Excerpts', '')
  lines.push(`- Excerpts: ${result.excerpts}`)
  lines.push(`- Fields found: ${result.excerptFields.length > 0 ? result.excerptFields.join(', ') : 'none'}`)
  lines.push('- Any prose next to the links is model text and is never used as an excerpt.')
  if (result.publishedField) lines.push(`- Date field: ${result.publishedField}`)
  lines.push('')

  lines.push('## What this means for the next plan', '')
  if (result.status === 'PASS') {
    lines.push('- Search adapter plan may start.')
    lines.push(`- It must parse shape \`${result.resultShape}\`.`)
    lines.push(`- It must use this argv: \`${result.command.join(' ')}\``)
    lines.push(`- Spawn the CLI as ${result.cliResolvedAs}.`)
  } else {
    lines.push('THE BUILD SEQUENCE STOPS HERE. Do not start the Search adapter plan. Report this file to the user.')
  }
  lines.push('')
  return lines.join('\n')
}
