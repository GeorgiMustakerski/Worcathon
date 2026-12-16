// Spike-only: locates the claude CLI and runs it once with a prompt on stdin.
import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'

export interface ResolvedCli {
  kind: 'exe' | 'npm-cmd-shim' | 'other'
  command: string
  prefixArgs: string[]
}

export const SPIKE_ARGS: string[] = [
  '-p',
  '--tools',
  'WebSearch',
  '--output-format',
  'stream-json',
  '--verbose',
  '--no-session-persistence',
  '--strict-mcp-config'
]

/** Finds the JS or native exe entry an npm .cmd shim calls; shimDir is the shim's folder. */
export function parseNpmCmdShim(text: string, shimDir: string): string | null {
  const re = /"%~?dp0%?(?![\\/]*node\.exe")[\\/]*([^"%]+\.(?:[cm]?js|exe))"/i
  const m = re.exec(text)
  if (!m) return null
  return join(shimDir, ...m[1]!.split(/[\\/]+/))
}

function whereClaude(): Promise<string> {
  return new Promise((resolve) => {
    execFile('where', ['claude'], { windowsHide: true }, (err, stdout) => {
      resolve(err ? '' : stdout)
    })
  })
}

export async function resolveClaudeCli(
  opts: { whereOutput?: string } = {}
): Promise<ResolvedCli | null> {
  const out = opts.whereOutput ?? (await whereClaude())
  const paths = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (paths.length === 0) return null
  const exe = paths.find((p) => extname(p).toLowerCase() === '.exe')
  if (exe) return { kind: 'exe', command: exe, prefixArgs: [] }
  for (const p of paths) {
    if (extname(p).toLowerCase() !== '.cmd') continue
    try {
      const entry = parseNpmCmdShim(readFileSync(p, 'utf8'), dirname(p))
      if (entry && existsSync(entry)) {
        if (extname(entry).toLowerCase() === '.exe') return { kind: 'exe', command: entry, prefixArgs: [] }
        return { kind: 'npm-cmd-shim', command: process.execPath, prefixArgs: [entry] }
      }
    } catch {
      // unreadable shim: try the next candidate
    }
  }
  // Anything else (an extensionless sh shim, say) cannot be spawned with shell:false.
  return null
}

export interface RunResult {
  exitCode: number | null
  timedOut: boolean
  stdoutLines: string[]
  stderr: string
  durationMs: number
}

export function runOnce(
  cli: ResolvedCli,
  args: string[],
  prompt: string,
  opts: { cwd: string; timeoutMs: number }
): Promise<RunResult> {
  return new Promise((resolve) => {
    const started = Date.now()
    const child = spawn(cli.command, [...cli.prefixArgs, ...args], {
      cwd: opts.cwd,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let settled = false
    const finish = (exitCode: number | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({
        exitCode,
        timedOut,
        stdoutLines: stdout.split(/\r?\n/).filter((l) => l.length > 0),
        stderr,
        durationMs: Date.now() - started
      })
    }
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, opts.timeoutMs)
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d))
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d))
    child.on('error', (e) => {
      stderr += String(e)
      finish(null)
    })
    child.on('close', (code) => finish(code))
    child.stdin.on('error', () => {})
    child.stdin.end(prompt)
  })
}
