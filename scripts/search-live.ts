import { SPIKE_CLAIMS } from './spike/claims'
import { createSearchAdapter, SearchError } from '../src/engine/index'

async function main(): Promise<number> {
  const adapter = createSearchAdapter({ runtime: { command: process.execPath, env: {} } })
  let failed = false
  for (const { id, claim } of SPIKE_CLAIMS) {
    try {
      const out = await adapter.search({ claim })
      const withExcerpt = out.results.filter((r) => r.excerpt).length
      console.log(
        `${id}: results=${out.results.length} withExcerpt=${withExcerpt} searchesRun=${out.searchesRun} cliVersionMatchesPinned=${String(out.cliVersionMatchesPinned)}`
      )
    } catch (e) {
      failed = true
      console.log(`${id}: error=${e instanceof SearchError ? e.kind : 'unknown'}`)
    }
  }
  return failed ? 1 : 0
}

main().then((code) => {
  process.exitCode = code
})
