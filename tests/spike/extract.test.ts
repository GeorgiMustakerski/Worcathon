import { describe, expect, it } from 'vitest'
import { extractRawSearchResults } from '../../scripts/spike/extract'

const j = (o: unknown): string => JSON.stringify(o)

describe('extractRawSearchResults', () => {
  it('reads shape tool_use_result', () => {
    const line = j({
      type: 'user',
      message: { content: [] },
      tool_use_result: {
        results: [
          { content: [{ title: 'A', url: 'https://a.example/x' }] },
          { content: [{ title: 'B', url: 'http://b.example/y' }] }
        ]
      }
    })
    const r = extractRawSearchResults([line])
    expect(r.results.map((x) => [x.title, x.url, x.shape])).toEqual([
      ['A', 'https://a.example/x', 'tool_use_result'],
      ['B', 'http://b.example/y', 'tool_use_result']
    ])
    expect(r.shapesSeen).toEqual(['tool_use_result'])
  })

  it('reads shape tool_result_links', () => {
    const links = [{ title: 'L1', url: 'https://l1.example' }, { title: 'L2', url: 'https://l2.example' }]
    const text = `Web search results for query: "q"\n\nLinks: ${j(links)}\n\nHere is a summary of what I found.`
    const line = j({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: 't', content: [{ type: 'text', text }] }] }
    })
    const r = extractRawSearchResults([line])
    expect(r.results.map((x) => x.url)).toEqual(['https://l1.example', 'https://l2.example'])
    expect(r.results[0]!.shape).toBe('tool_result_links')
    expect(r.results[0]!.excerpt).toBeNull()
    expect(r.modelSummaryPresent).toBe(true)
    expect(r.shapesSeen).toEqual(['tool_result_links'])
  })

  it('reads shape web_search_tool_result', () => {
    const line = j({
      type: 'user',
      message: {
        content: [
          {
            type: 'web_search_tool_result',
            content: [
              { type: 'web_search_result', title: 'W', url: 'https://w.example', encrypted_content: 'AAAA', page_age: '2 days' }
            ]
          }
        ]
      }
    })
    const r = extractRawSearchResults([line])
    expect(r.results).toHaveLength(1)
    expect(r.results[0]!.shape).toBe('web_search_tool_result')
    expect(r.results[0]!.excerpt).toBeNull()
    expect(r.results[0]!.publishedField).toBe('page_age')
    expect(r.excerptFieldsSeen).toEqual([])
  })

  it('reads web_search_tool_result inside an assistant event, never its text blocks', () => {
    const line = j({
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: 'Links: [{"title":"Model","url":"https://model.example"}]' },
          {
            type: 'web_search_tool_result',
            content: [{ type: 'web_search_result', title: 'Raw', url: 'https://raw.example' }]
          }
        ]
      }
    })
    const r = extractRawSearchResults([line])
    expect(r.results.map((x) => x.url)).toEqual(['https://raw.example'])
  })

  it('counts a duplicate url only once for shapes and excerpt fields', () => {
    const mk = (extra: object) =>
      j({ type: 'user', tool_use_result: { results: [{ content: [{ title: 'T', url: 'https://d.example', ...extra }] }] } })
    const r = extractRawSearchResults([mk({}), mk({ snippet: 's' })])
    expect(r.results).toHaveLength(1)
    expect(r.excerptFieldsSeen).toEqual([])
  })

  it('finds the real Links array after an earlier non-parsing occurrence', () => {
    const text = 'Query: Links: [oops\nLinks: [{"title":"T","url":"https://l.example"}]'
    const line = j({ type: 'user', message: { content: [{ type: 'tool_result', content: text }] } })
    expect(extractRawSearchResults([line]).results).toHaveLength(1)
  })

  it('does not throw on deeply nested input', () => {
    const deep = '['.repeat(20000) + ']'.repeat(20000)
    const line = '{"type":"user","tool_use_result":{"results":' + deep + '}}'
    expect(() => extractRawSearchResults([line])).not.toThrow()
  })

  it('ignores URLs in assistant text and result text', () => {
    const lines = [
      j({ type: 'assistant', message: { content: [{ type: 'text', text: 'see https://x.example' }] } }),
      j({ type: 'result', result: 'Links: [{"title":"T","url":"https://y.example"}]' })
    ]
    const r = extractRawSearchResults(lines)
    expect(r.results).toHaveLength(0)
    expect(r.shapesSeen).toEqual(['none'])
  })

  it('drops results without title or with non-http url', () => {
    const line = j({
      type: 'user',
      tool_use_result: {
        results: [
          {
            content: [
              { title: 'bad', url: 'javascript:alert(1)' },
              { title: 'bad', url: 'file:///etc/passwd' },
              { title: '  ', url: 'https://ok.example' },
              { title: 'bad', url: 'not a url' },
              { title: 'good', url: 'https://good.example' }
            ]
          }
        ]
      }
    })
    const r = extractRawSearchResults([line])
    expect(r.results.map((x) => x.url)).toEqual(['https://good.example'])
  })

  it('counts bad lines, never throws', () => {
    const r = extractRawSearchResults(['{', 'not json'])
    expect(r.parseErrors).toBe(2)
    expect(r.results).toEqual([])
  })

  it('records excerpt field', () => {
    const line = j({
      type: 'user',
      tool_use_result: { results: [{ content: [{ title: 'A', url: 'https://a.example', snippet: 'abc' }] }] }
    })
    const r = extractRawSearchResults([line])
    expect(r.results[0]!.excerpt).toBe('abc')
    expect(r.results[0]!.excerptField).toBe('snippet')
    expect(r.excerptFieldsSeen).toEqual(['snippet'])
  })

  it('reads init tools and version', () => {
    const line = j({ type: 'system', subtype: 'init', tools: ['WebSearch', 'Read'], claude_code_version: '2.1.0' })
    const r = extractRawSearchResults([line])
    expect(r.initTools).toEqual(['WebSearch', 'Read'])
    expect(r.cliVersion).toBe('2.1.0')
    const none = extractRawSearchResults([])
    expect(none.initTools).toBeNull()
    expect(none.cliVersion).toBeNull()
  })

  it('dedupes by url', () => {
    const line = j({
      type: 'user',
      tool_use_result: {
        results: [{ content: [{ title: 'A', url: 'https://a.example' }, { title: 'A2', url: 'https://a.example' }] }]
      }
    })
    const r = extractRawSearchResults([line])
    expect(r.results).toHaveLength(1)
    expect(r.results[0]!.title).toBe('A')
  })
})
