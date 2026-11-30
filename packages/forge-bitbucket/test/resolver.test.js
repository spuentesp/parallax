import { describe, expect, it } from 'vitest';

describe('resolver module', () => {
  it('builds the Forge resolver and exposes refreshPullRequest', async () => {
    const { handler } = await import('../src/resolver.js');
    expect(typeof handler).toBe('function');
  });
});
