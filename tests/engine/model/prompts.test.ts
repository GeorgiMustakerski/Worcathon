import { describe, expect, it } from 'vitest'
import { buildJudgePrompt, buildTriagePrompt } from '../../../src/engine/model/prompts'

const src = { url: 'https://a.example/x', title: 'T\u0000itle', publisher: 'P', publishedAt: null, excerpt: '' }

describe('prompts', () => {
  it('puts the claim between markers and collapses control chars', () => {
    const p = buildTriagePrompt('a\u0007b\nc')
    expect(p).toContain('<<<CLAIM\na b\nc\nCLAIM>>>')
  })
  it('puts claim and sources in one JSON array between markers', () => {
    const p = buildJudgePrompt('the claim', [src])
    const body = p.split('<<<SOURCES\n')[1]!.split('\nSOURCES>>>')[0]!
    const parsed = JSON.parse(body)
    expect(JSON.stringify(parsed)).toContain('the claim')
    expect(parsed.sources[0].title).toBe('T itle')
    expect(parsed.sources[0].url).toBe(src.url)
  })
  it('states the judging rules', () => {
    const p = buildJudgePrompt('c', [src])
    expect(p).toMatch(/only the sources listed/)
    expect(p).toMatch(/Never add sources, URLs or facts from memory/)
    expect(p).toMatch(/copying its url exactly/)
    expect(p).toMatch(/otherwise give null/)
    expect(p).toMatch(/5 only when there is real evidence on both sides/)
  })
})
