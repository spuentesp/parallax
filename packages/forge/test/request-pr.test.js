import { describe, expect, it } from 'vitest';
import { requestPrAnalysis } from '../src/index.js';

describe('requesting a pull request analysis from the panel', () => {
  it('uses the separate request token and forwards the backend status', async () => {
    let call;
    const result = await requestPrAnalysis(
      'https://github.com/NVIDIA/OpenShell/pull/123',
      async (url, init) => {
        call = { url, init };
        return { ok: true, status: 202, json: async () => ({ status: 'started' }) };
      },
      'request-only-token',
    );

    expect(call.url).toBe('https://marbled-river-9619.fly.dev/api/pr-requests');
    expect(call.init.method).toBe('POST');
    expect(call.init.headers.Authorization).toBe('Bearer request-only-token');
    expect(JSON.parse(call.init.body)).toEqual({
      prUrl: 'https://github.com/NVIDIA/OpenShell/pull/123',
    });
    expect(result).toEqual({ status: 'started' });
  });

  it('does not send a request when no request-only token is configured', async () => {
    let called = false;
    const result = await requestPrAnalysis(
      'https://github.com/NVIDIA/OpenShell/pull/123',
      async () => {
        called = true;
        throw new Error('should not call fetch');
      },
      '',
    );

    expect(called).toBe(false);
    expect(result).toEqual({ error: 'PR analysis requests are not enabled for this app.' });
  });
});
