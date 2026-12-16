# CHECKFY

Electron + Vite + React + TypeScript app, plus a live spike proving `claude -p --tools WebSearch` returns raw search results.

## Prerequisites

- Windows 11
- Node 26.9.x
- npm 11.19.x
- A signed-in Claude CLI (`claude`)

## Scripts

- `npm run dev` — start the app in development
- `npm run build` — build main, preload and renderer into `out/`
- `npm run typecheck` — type-check node and web projects
- `npm run lint` — ESLint, zero warnings allowed
- `npm test` — run the test suite
- `npm run check` — typecheck, lint and test
- `npm run spike:live` — run the live CLI search spike
- `npm run spike:verify` — verify the spike verdict

## Spike gate

The build sequence stops when the spike does not pass. Do not continue past the spike until `npm run spike:verify` is green.
