function stripWww(host: string): string {
  return host.startsWith('www.') ? host.slice(4) : host;
}

export function normalizeResultUrl(url: string): string {
  const u = new URL(url);
  const host = stripWww(u.hostname.toLowerCase());
  const port = u.port; // URL already drops default ports
  let path = u.pathname;
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return `${u.protocol.toLowerCase()}//${host}${port ? `:${port}` : ''}${path}${u.search}`;
}

export function publisherFromUrl(url: string): string {
  return stripWww(new URL(url).hostname.toLowerCase());
}

export function isHttpUrl(url: string): boolean {
  try {
    const p = new URL(url).protocol;
    return p === 'http:' || p === 'https:';
  } catch {
    return false;
  }
}
