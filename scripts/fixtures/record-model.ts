import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { PINNED_CLI_VERSION } from '../../src/engine/cli/pinned-version'
import { resolveClaudeCli } from '../../src/engine/cli/resolve'
import type { ClaudeCliLocation } from '../../src/engine/cli/resolve'
import { runClaudeCli } from '../../src/engine/cli/run'
import { classifyCliFailure } from '../../src/engine/cli/classify'
import { claudeModelArgs } from '../../src/engine/model/model-args'
import { buildJudgePrompt, buildTriagePrompt } from '../../src/engine/model/prompts'
import { JUDGE_JSON_SCHEMA, TRIAGE_JSON_SCHEMA } from '../../src/engine/model/schemas'
import type { JudgeSource } from '../../src/engine/model/types'
import { parseWebSearchStream } from '../../src/engine/search/parse-websearch-stream'
import { SPIKE_CLAIMS } from '../spike/claims'
import { scrubLine } from '../spike/scrub'

const CALL_TIMEOUT_MS = 60_000
const OPINION_CLAIM = 'Blue is the best colour.'

const root = join(__dirname, '..', '..')
const searchDir = join(root, 'fixtures', 'claude-cli', PINNED_CLI_VERSION, 'websearch')
const outDir = join(root, 'fixtures', 'claude-cli', PINNED_CLI_VERSION, 'model')

class NotRecorded extends Error {}

function field(event: unknown): 'structured_output' | 'result' | 'none' {
  const e = event as Record<string, unknown> | undefined
  if (e && typeof e.structured_output === 'object' && e.structured_output !== null) return 'structured_output'
  if (e && typeof e.result === 'string') return 'result'
  return 'none'
}

async function main(): Promise<void> {
  const loc: ClaudeCliLocation | null = await resolveClaudeCli({ runtime: { command: process.execPath, env: {} } })
  if (!loc) {
    console.log('NOT RECORDED: all (claude CLI not found)')
    return
  }
  const work = mkdtempSync(join(tmpdir(), 'checkfy-rec-model-'))
  const ctx = { cwd: work, home: homedir(), username: userInfo().username }
  mkdirSync(outDir, { recursive: true })
  const manifest: string[] = []

  const record = async (name: string, args: readonly string[], prompt: string, firstOnly: boolean, kind: string) => {
    const r = await runClaudeCli(loc, args, prompt, { timeoutMs: CALL_TIMEOUT_MS })
    const failure = classifyCliFailure(r)
    if (failure || r.events.length === 0) throw new NotRecorded(`${name} (${failure ?? 'no output'})`)
    const events = firstOnly ? r.events.slice(0, 1) : r.events
    const init = events.find((e) => (e as { subtype?: unknown }).subtype === 'init') ?? events[0]
    const line = scrubLine(JSON.stringify(firstOnly ? events[0] : init), ctx)
    writeFileSync(join(outDir, `${name}.json`), JSON.stringify(JSON.parse(line), null, 2) + '\n')
    const f = firstOnly ? field(r.events[0]) : 'n/a (no model JSON)'
    manifest.push(`- ${name}.json: ${kind}; JSON in \`${f}\`${firstOnly ? '; --json-schema inline' : ''}`)
    console.log(`recorded: ${name}`)
    return r
  }

  try {
    for (const c of SPIKE_CLAIMS) {
      const file = join(searchDir, `${c.id}.ndjson`)
      if (!existsSync(file)) throw new NotRecorded(`${c.id} (websearch fixture missing)`)
      const events = readFileSync(file, 'utf8')
        .split('\n')
        .filter((l) => l.trim() !== '')
        .map((l) => JSON.parse(l) as unknown)
      const sources: JudgeSource[] = parseWebSearchStream(events).results.map((s) => ({
        url: s.url,
        title: s.title,
        publisher: s.publisher,
        publishedAt: s.publishedAt,
        excerpt: s.excerpt ?? ''
      }))
      await record(`triage-${c.id}`, claudeModelArgs(TRIAGE_JSON_SCHEMA), buildTriagePrompt(c.claim), true, 'triage')
      await record(`judge-${c.id}`, claudeModelArgs(JUDGE_JSON_SCHEMA), buildJudgePrompt(c.claim, sources), true, 'judge')
    }
    await record(
      'tools-off-init',
      ['-p', '--tools', '', '--output-format', 'stream-json', '--verbose'],
      'Reply with OK.',
      false,
      'tools-off init event'
    )
    await record('triage-opinion', claudeModelArgs(TRIAGE_JSON_SCHEMA), buildTriagePrompt(OPINION_CLAIM), true, 'triage (opinion)')
    writeFileSync(
      join(outDir, 'MANIFEST.md'),
      `# Recorded model fixtures (claude ${PINNED_CLI_VERSION})\n\n${manifest.join('\n')}\n`
    )
  } catch (e) {
    if (e instanceof NotRecorded) {
      console.log(`NOT RECORDED: ${e.message}`)
      return
    }
    throw e
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

main().catch((e: unknown) => {
  console.error(e)
  process.exitCode = 1
})
