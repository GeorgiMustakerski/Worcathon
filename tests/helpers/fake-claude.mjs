/* global process, setTimeout */
// Fake claude CLI for tests. Usage: node fake-claude.mjs <mode> [args]
import { readFileSync, writeFileSync } from 'node:fs'

const [mode, a, b] = process.argv.slice(2)

function readStdin() {
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

switch (mode) {
  case 'replay':
    process.stdout.write(readFileSync(a, 'utf8'))
    break
  case 'fail':
    process.stderr.write(b ?? '')
    process.exit(Number(a))
    break
  case 'sleep':
    if (b) writeFileSync(b, String(process.pid))
    setTimeout(() => {}, Number(a))
    break
  case 'echo-stdin-to':
    writeFileSync(a, readStdin())
    break
  case 'dump-env-to':
    writeFileSync(a, JSON.stringify({ env: process.env, cwd: process.cwd() }))
    break
  case 'dump-argv-to':
    writeFileSync(a, JSON.stringify(process.argv.slice(2)))
    break
  case 'flood': {
    const chunk = 'x'.repeat(64 * 1024)
    let left = Number(a)
    const write = () => {
      while (left > 0) {
        const n = Math.min(left, chunk.length)
        left -= n
        if (!process.stdout.write(chunk.slice(0, n))) {
          process.stdout.once('drain', write)
          return
        }
      }
    }
    process.stdout.on('error', () => process.exit(0))
    write()
    break
  }
  default:
    process.exit(2)
}
