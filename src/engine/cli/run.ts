import { execFile, spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ClaudeCliLocation } from './resolve'
import { parseStreamJsonLines } from './stream-json'

export interface CliRunResult {
  exitCode: number | null
  spawnError: { code: string } | null
  timedOut: boolean
  aborted: boolean
  outputTooLarge: boolean
  events: unknown[]
  parseErrors: number
  /** stderr capped at 16KB; never stored or logged. */
  diagnostics: string
  durationMs: number
}

const STRIPPED_ENV = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX'
]
const STDERR_CAP = 16 * 1024
const DEFAULT_MAX_STDOUT = 10 * 1024 * 1024

function buildEnv(extra: Record<string, string>): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env, ...extra }
  for (const k of STRIPPED_ENV) delete env[k]
  return env
}

export async function runClaudeCli(
  loc: ClaudeCliLocation,
  args: readonly string[],
  stdinText: string,
  opts: { timeoutMs: number; signal?: AbortSignal; maxStdoutBytes?: number }
): Promise<CliRunResult> {
  const started = Date.now()
  const maxBytes = opts.maxStdoutBytes ?? DEFAULT_MAX_STDOUT
  const result: CliRunResult = {
    exitCode: null,
    spawnError: null,
    timedOut: false,
    aborted: false,
    outputTooLarge: false,
    events: [],
    parseErrors: 0,
    diagnostics: '',
    durationMs: 0
  }
  let cwd: string | null = null
  try {
    cwd = await mkdtemp(join(tmpdir(), 'checkfy-cli-'))
    const dir = cwd
    await new Promise<void>((resolve) => {
      const chunks: Buffer[] = []
      let bytes = 0
      let stderr = ''
      let settled = false
      const killTree = (child: ReturnType<typeof spawn>): void => {
        if (child.pid === undefined) return
        if (process.platform === 'win32') {
          execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {})
        } else {
          child.kill('SIGKILL')
        }
      }
      let child: ReturnType<typeof spawn>
      const timer = setTimeout(() => {
        result.timedOut = true
        if (child) killTree(child)
      }, opts.timeoutMs)
      const finish = (): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        opts.signal?.removeEventListener('abort', onAbort)
        const parsed = parseStreamJsonLines(Buffer.concat(chunks).toString('utf8'))
        result.events = parsed.events
        result.parseErrors = parsed.parseErrors
        result.diagnostics = stderr
        resolve()
      }
      const onAbort = (): void => {
        result.aborted = true
        if (child) killTree(child)
      }
      try {
        child = spawn(loc.command, [...loc.prefixArgs, ...args], {
          cwd: dir,
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: buildEnv(loc.extraEnv)
        })
      } catch (e) {
        result.spawnError = { code: (e as NodeJS.ErrnoException).code ?? 'UNKNOWN' }
        finish()
        return
      }
      child.on('error', (e: NodeJS.ErrnoException) => {
        result.spawnError = { code: e.code ?? 'UNKNOWN' }
        finish()
      })
      child.stdout!.on('data', (d: Buffer) => {
        if (result.outputTooLarge) return
        bytes += d.length
        if (bytes > maxBytes) {
          result.outputTooLarge = true
          killTree(child)
          return
        }
        chunks.push(d)
      })
      child.stderr!.on('data', (d: Buffer) => {
        if (stderr.length < STDERR_CAP) stderr = (stderr + d.toString('utf8')).slice(0, STDERR_CAP)
      })
      child.on('close', (code) => {
        if (settled) return
        result.exitCode = code
        finish()
      })
      child.stdin!.on('error', () => {})
      child.stdin!.end(stdinText)
      if (opts.signal) {
        if (opts.signal.aborted) onAbort()
        else opts.signal.addEventListener('abort', onAbort, { once: true })
      }
    })
  } catch (e) {
    result.spawnError ??= { code: (e as NodeJS.ErrnoException).code ?? 'UNKNOWN' }
  } finally {
    if (cwd) await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {})
  }
  result.durationMs = Date.now() - started
  return result
}
