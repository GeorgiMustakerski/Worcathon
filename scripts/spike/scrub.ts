export interface ScrubContext {
  cwd: string
  home: string
  username: string
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g
const CREDENTIAL_KEY = /^(?:apikey|api_key|authorization|token|email|account|organization|oauth.*)$/i
const ID_KEY = /^(?:session_id|uuid)$/i

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Match a path in its raw (\), JSON-escaped (\\) and forward-slash (/) spellings.
function pathPattern(path: string): RegExp | null {
  if (!path) return null
  const parts = path
    .split(/[\\/]+/)
    .filter((p) => p.length > 0)
    .map(escapeRe)
  return new RegExp(parts.join('(?:\\\\\\\\|\\\\|/)') + '(?![A-Za-z0-9_-])', 'gi')
}

function scrubString(s: string, ctx: ScrubContext, pathsOnly = false): string {
  let out = s
  const paths: Array<[string, string]> = [
    [ctx.cwd, '<CWD>'],
    [ctx.home, '<HOME>']
  ]
  paths.sort((a, b) => b[0].length - a[0].length)
  for (const [path, token] of paths) {
    const re = pathPattern(path)
    if (re) out = out.replace(re, token)
  }
  if (pathsOnly) return out
  out = out.replace(EMAIL, '<EMAIL>')
  if (ctx.username) {
    out = out.replace(
      new RegExp(`(?<![A-Za-z0-9_])${escapeRe(ctx.username)}(?![A-Za-z0-9_])`, 'g'),
      '<USER>'
    )
  }
  return out
}

const MAX_DEPTH = 64
// Titles and URLs are public search data: only paths are scrubbed from them.
const RESULT_KEY = /^(?:title|url)$/i

function scrubValue(v: unknown, ctx: ScrubContext, depth = 0, pathsOnly = false): unknown {
  if (depth > MAX_DEPTH) return '<DEEP>'
  if (typeof v === 'string') return scrubString(v, ctx, pathsOnly)
  if (Array.isArray(v)) return v.map((x) => scrubValue(x, ctx, depth + 1, pathsOnly))
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (CREDENTIAL_KEY.test(k)) continue
      out[k] = ID_KEY.test(k) ? '<ID>' : scrubValue(val, ctx, depth + 1, RESULT_KEY.test(k))
    }
    return out
  }
  return v
}

export function scrubLine(line: string, ctx: ScrubContext): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    return scrubString(line, ctx)
  }
  if (parsed === null || typeof parsed !== 'object') return scrubString(line, ctx)
  return JSON.stringify(scrubValue(parsed, ctx))
}
