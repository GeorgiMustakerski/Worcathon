export interface SearchResult {
  /** Trimmed, non-empty. */
  title: string;
  /** Raw URL, http/https only. */
  url: string;
  /** normalizeResultUrl(url). */
  normalizedUrl: string;
  /** Raw result field only, never model text. */
  excerpt: string | null;
  excerptField: string | null;
  /** publisherFromUrl(url). */
  publisher: string;
  /** Raw date string. */
  publishedAt: string | null;
}

export interface SearchRequest {
  claim: string;
}

export interface SearchOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface SearchOutcome {
  /** May be empty. */
  results: SearchResult[];
  provider: 'claude-cli' | 'brave';
  searchesRun: number;
  cliVersion: string | null;
  /** null for Brave. */
  cliVersionMatchesPinned: boolean | null;
}

export interface SearchAdapter {
  readonly id: 'claude-cli' | 'brave';
  /** Rejects only with SearchError. */
  search(req: SearchRequest, opts?: SearchOptions): Promise<SearchOutcome>;
}
