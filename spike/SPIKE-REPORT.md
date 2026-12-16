# CLI search spike report

**Verdict: PASS** — 3 of 3 claims returned titles and URLs in one raw shape

- Recorded at: 2026-12-16T13:21:17.106Z
- CLI version: 2.1.332
- CLI resolved as: exe
- Command: `claude -p --tools WebSearch --output-format stream-json --verbose --no-session-persistence --strict-mcp-config --allowedTools WebSearch`
- `--allowedTools WebSearch` needed: yes
- Init tools: WebSearch

## Claims

| id | exit code | duration ms | results | stderr class | fixture |
| --- | --- | --- | --- | --- | --- |
| water-boils-100c | 0 | 9151 | 17 | none | fixtures/claude-cli/2.1.332/websearch/water-boils-100c.ndjson |
| great-wall-visible-from-space | 0 | 10350 | 20 | none | fixtures/claude-cli/2.1.332/websearch/great-wall-visible-from-space.ndjson |
| eiffel-tower-height | 0 | 8749 | 20 | none | fixtures/claude-cli/2.1.332/websearch/eiffel-tower-height.ndjson |

## Raw shape

- Shape: `tool_use_result`
- Path to fields: user event → tool_use_result.results[].content[] → { title, url }

## Excerpts

- Excerpts: absent
- Fields found: none
- Any prose next to the links is model text and is never used as an excerpt.

## What this means for the next plan

- Search adapter plan may start.
- It must parse shape `tool_use_result`.
- It must use this argv: `claude -p --tools WebSearch --output-format stream-json --verbose --no-session-persistence --strict-mcp-config --allowedTools WebSearch`
- Spawn the CLI as exe.
