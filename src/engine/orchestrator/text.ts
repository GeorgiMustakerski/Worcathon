const MAX_EXCERPT_CHARS = 600

export function clampExcerpt(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= MAX_EXCERPT_CHARS) return t
  const cut = t.slice(0, MAX_EXCERPT_CHARS)
  const atBoundary = t.charAt(MAX_EXCERPT_CHARS) === ' '
  const lastSpace = cut.lastIndexOf(' ')
  const base = atBoundary || lastSpace <= 0 ? cut : cut.slice(0, lastSpace)
  return `${base.trimEnd()}…`
}

export function stripUrls(text: string): string {
  return text.replace(/(?:https?:\/\/|www\.)\S+/gi, '[link removed]')
}
