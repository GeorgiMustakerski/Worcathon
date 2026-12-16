import { describe, expect, it } from 'vitest';
import { isHttpUrl, normalizeResultUrl, publisherFromUrl } from '../../../src/engine/search/url';

describe('search url helpers', () => {
  it('normalizes host case, www, fragment, default port and trailing slash', () => {
    expect(normalizeResultUrl('HTTPS://WWW.Example.com:443/a/#x')).toBe('https://example.com/a');
  });
  it('keeps the query string', () => {
    expect(normalizeResultUrl('https://example.com/a/?q=1&r=2')).toBe('https://example.com/a?q=1&r=2');
  });
  it('keeps the root path and throws on unparseable input', () => {
    expect(normalizeResultUrl('https://www.example.com/')).toBe('https://example.com/');
    expect(() => normalizeResultUrl('nope')).toThrow(TypeError);
  });
  it('publisherFromUrl strips www', () => {
    expect(publisherFromUrl('https://www.bbc.co.uk/x')).toBe('bbc.co.uk');
    expect(publisherFromUrl('https://en.wikipedia.org/wiki/X')).toBe('en.wikipedia.org');
  });
  it('isHttpUrl rejects javascript:, file:, data: and malformed', () => {
    expect(isHttpUrl('http://a.com')).toBe(true);
    expect(isHttpUrl('https://a.com/x')).toBe(true);
    for (const u of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'not a url', '']) {
      expect(isHttpUrl(u)).toBe(false);
    }
  });
});
