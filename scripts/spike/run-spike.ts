// Spike-only live entry point: runs the claude CLI against the spike claims and writes the verdict.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SPIKE_CLAIMS } from './claims'
import { resolveClaudeCli, runOnce, SPIKE_ARGS } from './cli'
import type { ResolvedCli, RunResult } from './cli'
import { extractRawSearchResults } from './extract'
import type { SpikeExtraction } from './extract'
import { decideSpikeStatus, renderSpikeReport } from './report'
import type { SpikeClaimRun, SpikeResult } from './report'
import { scrubLine } from './scrub'

const TIMEOUT_MS = 120_000

export type StderrClass = SpikeClaimRun['stderrClass']

/** Classifies why a run failed from its stderr and result text. */
export function classifyFailure(text: string): StderrClass {
  if (/not (?:signed|logged) in|\blogin\b|\bauth|\/login/i.test(text)) return 'not-signed-in'
  if (/rate limit|usage limit|quota/i.test(text)) return 'limit'
  if (/ENOTFOUND|ECONNREFUSED|network|offline/i.test(text)) return 'offline'
  return text.trim() ? 'other' : 'none'
}

/** Pulls `x.y.z` out of `claude --version` output. */
export function parseSemver(raw: string): string | null {
  const m = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/.exec(raw)
  return m ? m[0] : null
}

function blockText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((c) => (c && typeof c === 'object' && typeof (c as { text?: unknown }).text === 'string' ? (c as { text: string }).text : ''))
      .join(' ')
  }
  return ''
}

/** True when a raw tool_result error says the tool call was denied for permission. */
export function hasPermissionDenial(lines: string[]): boolean {
  for (const line of lines) {
    let ev: unknown
    try {
      ev = JSON.parse(line)
    } catch {
      continue
    }
    const content = (ev as { message?: { content?: unknown } } | null)?.message?.content
    if (!Array.isArray(content)) continue
    for (const b of content) {
      const block = b as { type?: unknown; is_error?: unknown; content?: unknown }
      if (block?.type === 'tool_result' && block.is_error === true && /permission/i.test(blockText(block.content))) {
        return true
      }
    }
  }
  return false
}

function resultText(lines: string[]): string {
  const parts: string[] = []
  for (const line of lines) {
    try {
      const ev = JSON.parse(line) as { type?: unknown; result?: unknown }
      if (ev.type === 'result' && typeof ev.result === 'string') parts.push(ev.result)
    } catch {
      // not JSON: ignore
    }
  }
  return parts.join('\n')
}

function prompt(claim: string): string {
  return `Use the WebSearch tool to search the web for evidence about the claim below. Run one precise search. Then reply only with DONE.\nClaim: ${claim}`
}

async function runClaim(cli: ResolvedCli, args: string[], claim: string, cwd: string): Promise<RunResult> {
  let res = await runOnce(cli, args, prompt(claim), { cwd, timeoutMs: TIMEOUT_MS })
  if (res.timedOut) res = await runOnce(cli, args, prompt(claim), { cwd, timeoutMs: TIMEOUT_MS })
  return res
}

function writeFile(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text, 'utf8')
}

function writeResult(root: string, result: SpikeResult): void {
  writeFile(join(root, 'spike', 'spike-result.json'), JSON.stringify(result, null, 2) + '\n')
  writeFile(join(root, 'spike', 'SPIKE-REPORT.md'), renderSpikeReport(result).replace(/\r\n/g, '\n'))
}

async function main(): Promise<number> {
  const root = process.cwd()
  const recordedAt = new Date().toISOString()
  const cli = await resolveClaudeCli()

  const finish = (result: SpikeResult): number => {
    writeResult(root, result)
    const line =
      result.status === 'PASS' ? 'SPIKE PASS' : `SPIKE ${result.status}: ${result.reason}`
    console.log(line)
    return result.status === 'PASS' ? 0 : result.status === 'FAIL' ? 1 : 2
  }

  const baseResult = (): SpikeResult => ({
    status: 'BLOCKED',
    reason: '',
    recordedAt,
    cliVersion: 'unknown',
    cliResolvedAs: cli?.kind ?? 'other',
    command: [],
    neededAllowedTools: false,
    initTools: null,
    resultShape: 'none',
    excerpts: 'absent',
    excerptFields: [],
    modelSummaryPresent: false,
    publishedField: null,
    claims: []
  })

  if (!cli) {
    const decided = decideSpikeStatus({ cliFound: false, cliVersion: null, runs: [] })
    return finish({ ...baseResult(), ...decided })
  }

  const work = mkdtempSync(join(tmpdir(), 'checkfy-spike-'))
  try {
    const ver = await runOnce(cli, ['--version'], '', { cwd: work, timeoutMs: 30_000 })
    const raw = ver.stdoutLines.join('\n').trim()
    const parsedVersion = parseSemver(raw)
    const cliVersion = parsedVersion ?? 'unknown'

    const ctx = { cwd: work, home: homedir(), username: userInfo().username }
    let args = [...SPIKE_ARGS]
    let neededAllowedTools = false
    let results: RunResult[] = []
    for (let pass = 0; pass < 2; pass++) {
      results = []
      for (const c of SPIKE_CLAIMS) results.push(await runClaim(cli, args, c.claim, work))
      if (pass === 0 && results[0] && hasPermissionDenial(results[0].stdoutLines)) {
        args = [...SPIKE_ARGS, '--allowedTools', 'WebSearch']
        neededAllowedTools = true
        continue
      }
      break
    }

    const runs: SpikeClaimRun[] = []
    const extractions: SpikeExtraction[] = []
    SPIKE_CLAIMS.forEach((c, i) => {
      const r = results[i]
      if (!r) return
      const extraction = extractRawSearchResults(r.stdoutLines)
      extractions.push(extraction)
      const failed = r.timedOut || r.exitCode !== 0
      const stderrClass = failed ? classifyFailure(`${r.stderr}\n${resultText(r.stdoutLines)}`) : 'none'
      const scrubbed = r.stdoutLines.map((l) => scrubLine(l, ctx))
      const fixture = `fixtures/claude-cli/${cliVersion}/websearch/${c.id}.ndjson`
      writeFile(join(root, fixture), scrubbed.join('\n') + '\n')
      runs.push({
        id: c.id,
        exitCode: r.exitCode,
        timedOut: r.timedOut,
        durationMs: r.durationMs,
        extraction,
        stderrClass,
        fixture,
        stderrExcerpt: failed ? scrubLine(r.stderr.trim().slice(0, 300), ctx) || undefined : undefined
      })
    })

    const command = ['claude', ...args]
    writeFile(
      join(root, 'fixtures', 'claude-cli', 'cli-version.json'),
      JSON.stringify({ version: cliVersion, raw, recordedAt, resolvedAs: cli.kind, command }, null, 2) + '\n'
    )

    const decided = decideSpikeStatus({ cliFound: true, cliVersion: parsedVersion, runs })
    const withResults = extractions.filter((e) => e.results.length > 0)
    const first = withResults[0]?.results[0]
    const excerptFields = [...new Set(extractions.flatMap((e) => e.excerptFieldsSeen))]
    const published = withResults.flatMap((e) => e.results).find((x) => x.publishedField)?.publishedField ?? null
    const all = withResults.flatMap((e) => e.results)
    const excerpts: SpikeResult['excerpts'] =
      all.length > 0 && all.every((x) => x.excerpt) ? 'present' : all.some((x) => x.excerpt) ? 'partial' : 'absent'

    return finish({
      ...decided,
      recordedAt,
      cliVersion,
      cliResolvedAs: cli.kind,
      command,
      neededAllowedTools,
      initTools: extractions.map((e) => e.initTools).find((t) => t !== null) ?? null,
      resultShape: first?.shape ?? 'none',
      excerpts,
      excerptFields,
      modelSummaryPresent: extractions.some((e) => e.modelSummaryPresent),
      publishedField: published,
      claims: runs.map((r) => ({
        id: r.id,
        exitCode: r.exitCode,
        timedOut: r.timedOut,
        durationMs: r.durationMs,
        resultCount: r.extraction.results.length,
        fixture: r.fixture,
        stderrClass: r.stderrClass,
        stderrExcerpt: r.stderrExcerpt
      }))
    })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code
    },
    (e: unknown) => {
      console.error(e)
      process.exitCode = 1
    }
  )
}
