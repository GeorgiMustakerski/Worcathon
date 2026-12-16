import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { resolveClaudeCli } from '../../src/engine/cli/resolve'
import type { ClaudeCliLocation } from '../../src/engine/cli/resolve'
import { runClaudeCli } from '../../src/engine/cli/run'
import type { CliRunResult } from '../../src/engine/cli/run'
import { classifyCliFailure } from '../../src/engine/cli/classify'
import { scrubLine } from '../spike/scrub'

const CLAIM = 'water-boils-100c'
const CLAIM_TEXT = 'Water boils at 100 degrees Celsius at sea level.'
const CASE_TIMEOUT_MS = 30_000

const root = join(__dirname, '..', '..')
const version = (
  JSON.parse(readFileSync(join(root, 'fixtures', 'claude-cli', 'cli-version.json'), 'utf8')) as {
    version: string
    command: string[]
  }
)
const ARGS = version.command.slice(1)
const outDir = join(root, 'fixtures', 'claude-cli', version.version, 'errors')

type CaseId = 'signed-out' | 'offline' | 'timeout'

interface Recorded {
  case: CaseId
  exitCode: number | null
  timedOut: boolean
  stdoutLines: string[]
  stderr: string
}

function withEnv(loc: ClaudeCliLocation, env: Record<string, string>): ClaudeCliLocation {
  return { ...loc, extraEnv: { ...loc.extraEnv, ...env } }
}

async function main(): Promise<void> {
  const loc = await resolveClaudeCli({ runtime: { command: process.execPath, env: {} } })
  if (!loc) {
    console.log('NOT RECORDED: all (claude CLI not found)')
    return
  }
  const work = mkdtempSync(join(tmpdir(), 'checkfy-rec-'))
  const ctx = { cwd: work, home: homedir(), username: userInfo().username }
  mkdirSync(outDir, { recursive: true })
  const prompt = `Search the web to check this claim: ${CLAIM_TEXT} (${CLAIM})`

  const cases: Array<{ id: CaseId; loc: ClaudeCliLocation; timeoutMs: number; cleanup?: () => void }> = []
  const emptyCfg = mkdtempSync(join(tmpdir(), 'checkfy-rec-cfg-'))
  cases.push({
    id: 'signed-out',
    loc: withEnv(loc, { CLAUDE_CONFIG_DIR: emptyCfg }),
    timeoutMs: CASE_TIMEOUT_MS,
    cleanup: () => rmSync(emptyCfg, { recursive: true, force: true })
  })
  cases.push({
    id: 'offline',
    loc: withEnv(loc, { HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9' }),
    timeoutMs: CASE_TIMEOUT_MS
  })
  cases.push({ id: 'timeout', loc, timeoutMs: 1 })

  try {
    for (const c of cases) {
      try {
        const r: CliRunResult = await runClaudeCli(c.loc, ARGS, prompt, { timeoutMs: c.timeoutMs })
        const kind = classifyCliFailure(r)
        if (kind !== c.id) {
          console.log(`NOT RECORDED: ${c.id} (classified as ${String(kind)}, exit ${String(r.exitCode)})`)
          continue
        }
        const timeoutCase = c.id === 'timeout'
        const rec: Recorded = {
          case: c.id,
          exitCode: timeoutCase ? null : r.exitCode,
          timedOut: r.timedOut,
          stdoutLines: timeoutCase ? [] : r.events.map((e) => scrubLine(JSON.stringify(e), ctx)),
          stderr: timeoutCase ? '' : scrubLine(r.diagnostics, ctx)
        }
        writeFileSync(join(outDir, `${c.id}.json`), JSON.stringify(rec, null, 2) + '\n')
        console.log(`recorded: ${c.id}`)
      } finally {
        c.cleanup?.()
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

main().catch((e: unknown) => {
  console.error(e)
  process.exitCode = 1
})
