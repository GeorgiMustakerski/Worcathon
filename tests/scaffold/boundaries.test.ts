import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

const eslint = new ESLint()

async function lint(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath })
  return result!.messages
}

describe('engine/UI import boundaries', () => {
  it('engine cannot import electron', async () => {
    const messages = await lint(`import { app } from 'electron'\nexport const a = app\n`, 'src/engine/x.ts')
    expect(messages.map((m) => m.ruleId)).toEqual(['@typescript-eslint/no-restricted-imports'])
  })

  it('engine cannot import react', async () => {
    const messages = await lint(`import React from 'react'\nexport const a = React\n`, 'src/engine/x.ts')
    expect(messages.map((m) => m.ruleId)).toEqual(['@typescript-eslint/no-restricted-imports'])
  })

  it('renderer cannot import node or electron', async () => {
    const fsMessages = await lint(`import fs from 'node:fs'\nexport const a = fs\n`, 'src/renderer/x.tsx')
    expect(fsMessages.map((m) => m.ruleId)).toEqual(['@typescript-eslint/no-restricted-imports'])
    const elMessages = await lint(
      `import { ipcRenderer } from 'electron'\nexport const a = ipcRenderer\n`,
      'src/renderer/x.tsx'
    )
    expect(elMessages.map((m) => m.ruleId)).toEqual(['@typescript-eslint/no-restricted-imports'])
  })

  it('renderer may import engine types', async () => {
    const messages = await lint(`import type { X } from '../engine/index'\nexport type Y = X\n`, 'src/renderer/x.tsx')
    expect(messages).toEqual([])
  })

  it('renderer cannot import engine values', async () => {
    const messages = await lint(`import { x } from '../engine/index'
export const y = x
`, 'src/renderer/x.tsx')
    expect(messages.map((m) => m.ruleId)).toEqual(['@typescript-eslint/no-restricted-imports'])
  })

  it('no console in src', async () => {
    const messages = await lint(`console.log(1)\n`, 'src/main/x.ts')
    expect(messages.map((m) => m.ruleId)).toContain('no-console')
  })
})
