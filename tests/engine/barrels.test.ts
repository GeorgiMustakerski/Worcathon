import { describe, expect, it } from 'vitest';
import * as engine from '../../src/engine/index';
import * as search from '../../src/engine/search/index';
import * as cli from '../../src/engine/cli/index';

describe('engine barrels', () => {
  it('expose no Brave symbols', () => {
    for (const mod of [engine, search]) {
      expect(Object.keys(mod).filter((k) => /brave/i.test(k))).toEqual([]);
    }
  });

  it('search barrel exports its runtime API', () => {
    for (const k of ['ClaudeCliSearchAdapter', 'createSearchAdapter', 'normalizeResultUrl', 'publisherFromUrl', 'isHttpUrl', 'MAX_CLAIM_CHARS']) {
      expect(search).toHaveProperty(k);
    }
  });

  it('cli barrel exports its runtime API and keeps CLAUDE_SEARCH_ARGS internal', () => {
    for (const k of ['resolveClaudeCli', 'resetClaudeCliCache', 'getClaudeCliVersion', 'runClaudeCli', 'parseStreamJsonLines', 'classifyCliFailure', 'SearchError', 'PINNED_CLI_VERSION']) {
      expect(cli).toHaveProperty(k);
    }
    expect(cli).not.toHaveProperty('CLAUDE_SEARCH_ARGS');
  });

  it('engine barrel re-exports both', () => {
    expect(engine).toHaveProperty('createSearchAdapter');
    expect(engine).toHaveProperty('runClaudeCli');
  });

  it('createSearchAdapter builds a claude-cli adapter', () => {
    expect(search.createSearchAdapter({ runtime: { command: process.execPath, env: {} } }).id).toBe('claude-cli');
  });
});
