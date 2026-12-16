export function parseStreamJsonLines(text: string): { events: unknown[]; parseErrors: number } {
  const events: unknown[] = []
  let parseErrors = 0
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r+$/, '')
    if (line.trim().length === 0) continue
    try {
      events.push(JSON.parse(line))
    } catch {
      parseErrors += 1
    }
  }
  return { events, parseErrors }
}
