import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('Jira pull request panel', () => {
  let originalWindow;
  let PullRequest;

  beforeAll(async () => {
    originalWindow = globalThis.window;
    globalThis.window = { location: { search: '' } };
    ({ default: PullRequest } = await import('../panel/src/PullRequest.jsx'));
  });

  afterAll(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  });

  it('offers the explicit request action for an unanalyzed pull request', () => {
    const html = renderToStaticMarkup(
      createElement(PullRequest, {
        pr: {
          url: 'https://github.com/NVIDIA/OpenShell/pull/123',
          note: 'This pull request has not been analysed yet.',
          requestable: true,
        },
        refresh: async () => {},
      }),
    );

    expect(html).toContain('Analyse this pull request');
    expect(html).toContain('has not been analysed yet');
  });

  it('does not offer a request action unless the review marks the PR requestable', () => {
    const html = renderToStaticMarkup(
      createElement(PullRequest, {
        pr: {
          url: 'https://github.com/NVIDIA/OpenShell/pull/123',
          note: 'Analysis is analyzing; check back shortly.',
        },
        refresh: async () => {},
      }),
    );

    expect(html).not.toContain('Analyse this pull request');
  });
});
