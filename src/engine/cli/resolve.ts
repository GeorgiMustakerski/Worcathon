import { execFile } from 'node:child_process'
import { access, readFile as fsReadFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'

export interface NodeRuntime {
  command: string
  env: Record<string, string>
}

export interface ClaudeCliLocation {
  kind: 'exe' | 'npm-cmd-shim'
  command: string
  prefixArgs: string[]
  extraEnv: Record<string, string>
}

interface ResolveOpts {
  runtime: NodeRuntime
  whereOutput?: string
  readFile?: (p: string) => Promise<string>
}

let cached: Promise<ClaudeCliLocation | null> | null = null

export function resetClaudeCliCache(): void {
  cached = null
}

function whereClaude(): Promise<string> {
  return new Promise((resolve) => {
    execFile('where', ['claude'], { windowsHide: true }, (err, stdout) => {
      resolve(err ? '' : stdout)
    })
  })
}

function parseNpmCmdShim(text: string, shimDir: string): string | null {
  const re = /"%~?dp0%?(?![\\/]*node\.exe")[\\/]*([^"%]+\.(?:[cm]?js|exe))"/i
  const m = re.exec(text)
  if (!m) return null
  return join(shimDir, ...m[1]!.split(/[\\/]+/))
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

async function resolveUncached(opts: ResolveOpts): Promise<ClaudeCliLocation | null> {
  const out = opts.whereOutput ?? (await whereClaude())
  const paths = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const exe = paths.find((p) => extname(p).toLowerCase() === '.exe')
  if (exe) return { kind: 'exe', command: exe, prefixArgs: [], extraEnv: {} }
  const read = opts.readFile ?? ((p: string) => fsReadFile(p, 'utf8'))
  for (const p of paths) {
    if (extname(p).toLowerCase() !== '.cmd') continue
    try {
      const entry = parseNpmCmdShim(await read(p), dirname(p))
      if (!entry || !(await exists(entry))) continue
      if (extname(entry).toLowerCase() === '.exe') {
        return { kind: 'exe', command: entry, prefixArgs: [], extraEnv: {} }
      }
      return {
        kind: 'npm-cmd-shim',
        command: opts.runtime.command,
        prefixArgs: [entry],
        extraEnv: opts.runtime.env
      }
    } catch {
      // unreadable shim: try the next candidate
    }
  }
  return null
}

export function resolveClaudeCli(opts: ResolveOpts): Promise<ClaudeCliLocation | null> {
  cached ??= resolveUncached(opts)
  return cached
}

export function getClaudeCliVersion(
  loc: ClaudeCliLocation,
  opts: { timeoutMs?: number } = {}
): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      loc.command,
      [...loc.prefixArgs, '--version'],
      {
        windowsHide: true,
        shell: false,
        timeout: opts.timeoutMs ?? 10000,
        env: { ...process.env, ...loc.extraEnv }
      },
      (err, stdout) => {
        if (err) return resolve(null)
        const m = /\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?/.exec(String(stdout))
        resolve(m ? m[0] : null)
      }
    )
  })
}
