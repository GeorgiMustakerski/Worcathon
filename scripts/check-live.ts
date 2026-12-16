import { SPIKE_CLAIMS } from './spike/claims'
import { createDefaultOrchestrator } from '../src/engine/index'

async function main(): Promise<number> {
  const orchestrator = createDefaultOrchestrator({ runtime: { command: process.execPath, env: {} } })
  let failed = false
  for (const { id, claim } of SPIKE_CLAIMS) {
    const out = await orchestrator.check({ claim })
    if (out.ok) {
      const { result, meta } = out
      console.log(
        `${id}: band=${result.label} supporting=${result.supporting.length} contradicting=${result.contradicting.length} droppedCitations=${meta.droppedCitations}`
      )
    } else {
      failed = true
      console.log(`${id}: error=${out.error.kind}`)
    }
  }
  return failed ? 1 : 0
}

main().then((code) => {
  process.exitCode = code
})
