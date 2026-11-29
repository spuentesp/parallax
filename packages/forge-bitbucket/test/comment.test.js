// The Bitbucket comment and how it is posted. Only Forge's own package (the process edge) is faked;
// the handler receives its Bitbucket and Parallax calls as injected transports.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({
  default: {
    asApp: () => ({
      requestBitbucket: () => {
        throw new Error('not in tests');
      },
    }),
  },
  route: (strings, ...values) =>
    strings.reduce(
      (acc, s, i) => acc + s + (i < values.length ? encodeURIComponent(values[i]) : ''),
      '',
    ),
  assumeTrustedRoute: (x) => x,
  fetch: () => {
    throw new Error('not in tests');
  },
}));

const { formatComment, jiraKeyOf, HEADER, FOOTER_MARK } = await import('../src/format.js');
const { handlePullRequest } = await import('../src/index.js');

// The real review of the demo pull request (spuentesp/openshell#2), trimmed.
const review = {
  expected: {
    summary: { targets: 2, consumers: 3, provenByCode: 3, inferredOnly: 0 },
    targets: [
      {
        node: { label: 'rpc:openshell.v1.OpenShell/ListSandboxTemplates', kind: 'endpoint' },
        consumersTotal: 1,
        consumers: [{ service: 'openshell-sdk', provenance: 'deterministic', usages: 2 }],
      },
      {
        node: { label: 'openshell-gateway', kind: 'service' },
        consumersTotal: 3,
        consumers: [
          { service: 'OpenShell', provenance: 'deterministic', usages: 22 },
          { service: 'nemoclaw', provenance: 'deterministic', usages: 3 },
          { service: 'openshell-sdk', provenance: 'inferred', usages: 23 },
        ],
      },
    ],
  },
  pullRequest: {
    assessment: {
      status: 'PARTIAL',
      counts: { verified: 1, needsInvestigation: 0, noKnownImpact: 0, couldNotCompare: 8 },
      coverage: { complete: false },
      findings: [
        {
          endpoint: 'rpc:openshell.v1.OpenShell/ListSandboxTemplates',
          change: 'EndpointRemoved',
          compat: 'Breaking',
          class: 'Verified',
          affectedDistinct: 1,
          affectedByRepo: { OpenShell: 1 },
        },
      ],
      findingsTotal: 1,
      couldNotCompare: Array.from({ length: 8 }, (_, i) => ({ endpoint: `rpc:m${i}` })),
      codeImpact: { repo: 'OpenShell', symbolsTotal: 0 },
    },
    drift: { headline: 'The PR touched exactly what the ticket named (1 contract change).' },
    nextSteps: [
      'Coordinate before merging: ListSandboxTemplates was removed and the engine proved 1 consumer in OpenShell uses it.',
    ],
  },
  // Owners the Jira/Confluence app stored on the server (read from the Confluence pages).
  contacts: [
    {
      service: 'nemoclaw',
      owner: 'Platform team',
      criticality: 'High',
      sourceUrl:
        'https://demo.atlassian.net/wiki/spaces/DOCS/pages/100/Service_architecture:_nemoclaw',
    },
  ],
};
const pr = {
  repo: 'openshell',
  base: 'd4e32263eb45',
  head: 'a5ec25f9ab7f',
  branch: 'OSP-10-remove-list-sandbox-templates',
  title: 'Remove the ListSandboxTemplates RPC',
};

describe('formatComment', () => {
  // JIRA_BASE_URL of the same site the owner's Confluence page lives on.
  const text = formatComment(review, pr, { jiraBase: 'https://demo.atlassian.net/' });

  it('leads with the engine headline and lists what the pull request changed', () => {
    expect(text.startsWith(HEADER)).toBe(true);
    expect(text).toContain('**The PR touched exactly what the ticket named (1 contract change).**');
    expect(text).toContain(
      '**Breaking** · `rpc:openshell.v1.OpenShell/ListSandboxTemplates` EndpointRemoved · proven by the engine · 1 consumer: OpenShell (1)',
    );
    expect(text).toContain('8 methods in changed interface files could not be compared');
    expect(text).toContain('`rpc:m4` and 3 more. That is not evidence');
    expect(text).toContain('Coverage is incomplete');
  });

  it('separates every heading from its list with a blank line (Bitbucket Markdown needs it)', () => {
    const lines = text.split('\n');
    for (const h of [
      '**What this pull request changed**',
      '**What the description predicts**',
      '**What to do next**',
    ]) {
      const i = lines.findIndex((l) => l.startsWith(h));
      expect(i, h).toBeGreaterThan(-1);
      expect(lines[i + 1], h).toBe('');
    }
  });

  it('keeps proof levels apart in the prediction', () => {
    expect(text).toContain(
      'OpenShell (proven by code), nemoclaw (proven by code), openshell-sdk (inferred)',
    );
  });

  it('names who to talk to, with where the owner came from', () => {
    expect(text).toContain('**Talk to**');
    expect(text).toContain(
      "- **Platform team** (owns nemoclaw, high criticality) — owner written on [the service's Confluence page](https://demo.atlassian.net/wiki/spaces/DOCS/pages/100/Service_architecture:_nemoclaw).",
    );
  });

  it('omits the owner when its source page is on another site than JIRA_BASE_URL', () => {
    // All Forge installs share one server org, so an annotation from another judge's
    // Confluence can be stored; it must not be shown here.
    const t = formatComment(review, pr, { jiraBase: 'https://other.atlassian.net' });
    expect(t).not.toContain('**Talk to**');
    expect(t).not.toContain('Platform team');
  });

  it('omits the owner when JIRA_BASE_URL is not configured (site cannot be verified)', () => {
    const t = formatComment(review, pr, { jiraBase: undefined });
    expect(t).not.toContain('**Talk to**');
    expect(t).not.toContain('Platform team');
  });

  it('omits the owner when no source page URL was stored (site cannot be verified)', () => {
    const t = formatComment(
      {
        ...review,
        contacts: [{ service: 'sdk', owner: 'SDK team', criticality: null, sourceUrl: null }],
      },
      pr,
      { jiraBase: 'https://demo.atlassian.net' },
    );
    expect(t).not.toContain('**Talk to**');
    expect(t).not.toContain('SDK team');
  });

  it('shows the owner when the source page URL is on the same site, different path or case', () => {
    const t = formatComment(
      {
        ...review,
        contacts: [
          {
            service: 'nemoclaw',
            owner: 'Platform team',
            criticality: 'High',
            sourceUrl:
              'https://DEMO.atlassian.net/wiki/spaces/DOCS/pages/100/Service_architecture:_nemoclaw',
          },
        ],
      },
      pr,
      { jiraBase: 'https://demo.atlassian.net' },
    );
    expect(t).toContain('**Talk to**');
    expect(t).toContain('**Platform team** (owns nemoclaw, high criticality)');
  });

  it('has no Talk to section when nobody stored an owner', () => {
    const t = formatComment({ ...review, contacts: [] }, pr, {
      jiraBase: 'https://demo.atlassian.net',
    });
    expect(t).not.toContain('**Talk to**');
  });

  it('links the Jira ticket from the branch and says where the prediction comes from', () => {
    expect(text).toContain('[OSP-10](https://demo.atlassian.net/browse/OSP-10)');
    expect(text).toContain(FOOTER_MARK);
    expect(text).toContain('title and description');
  });

  it('says plainly when the commits were never analysed', () => {
    const t = formatComment(
      {
        expected: review.expected,
        pullRequest: { note: 'These commits have not been analysed by Parallax yet.' },
      },
      pr,
    );
    expect(t).toContain('**These commits have not been analysed by Parallax yet.**');
    expect(t).not.toContain('What this pull request changed');
  });

  it('reports a server error instead of an empty review', () => {
    expect(formatComment({ error: 'Parallax API answered HTTP 502' }, pr)).toContain(
      'could not review this pull request: Parallax API answered HTTP 502',
    );
  });
});

describe('jiraKeyOf', () => {
  it('prefers the branch, then the title', () => {
    expect(jiraKeyOf({ branch: 'OSP-10-x', title: 'ABC-1 y' })).toBe('OSP-10');
    expect(jiraKeyOf({ branch: 'feature/x', title: 'ABC-1 y' })).toBe('ABC-1');
    expect(jiraKeyOf({ branch: 'feature/x', title: 'no key' })).toBeNull();
  });
});

describe('handlePullRequest', () => {
  const event = {
    workspace: { uuid: '{w}' },
    repository: { uuid: '{r}', slug: 'openshell' },
    pullrequest: { id: 7 },
  };
  const prJson = {
    title: pr.title,
    description: 'Remove rpc openshell.v1.OpenShell/ListSandboxTemplates',
    source: { branch: { name: pr.branch }, commit: { hash: pr.head } },
    destination: { commit: { hash: pr.base }, repository: { full_name: 'ws/openshell' } },
  };
  const ok = (body, status = 200) => ({ ok: true, status, json: async () => body });

  function bitbucket(existing = []) {
    const calls = [];
    const fn = async (path, init) => {
      calls.push({ path: String(path), method: init?.method ?? 'GET', body: init?.body });
      if (/comments\/\d+$/.test(String(path))) return ok({ id: 1 });
      if (String(path).includes('/comments'))
        return init?.method === 'POST' ? ok({ id: 99 }, 201) : ok({ values: existing });
      return ok(prJson);
    };
    return { fn, calls };
  }

  it('reviews the pull request by its own commits and text, and posts one comment', async () => {
    const bb = bitbucket();
    const seen = [];
    const result = await handlePullRequest(event, {
      bitbucket: bb.fn,
      review: async (a) => {
        seen.push(a);
        return review;
      },
      jiraBase: () => undefined,
    });
    expect(seen[0]).toMatchObject({ repo: 'openshell', head: pr.head, base: pr.base });
    expect(seen[0].text).toContain('Remove rpc openshell.v1.OpenShell/ListSandboxTemplates');
    expect(result).toEqual({ created: 99 });
    const post = bb.calls.find((c) => c.method === 'POST');
    expect(JSON.parse(post.body).content.raw).toContain(HEADER);
  });

  it('updates its earlier comment instead of stacking a new one', async () => {
    const bb = bitbucket([
      { id: 42, content: { raw: `${HEADER}\nold\n${FOOTER_MARK}` } },
      { id: 5, content: { raw: 'a human comment' } },
    ]);
    const result = await handlePullRequest(event, {
      bitbucket: bb.fn,
      review: async () => review,
      jiraBase: () => undefined,
    });
    expect(result).toEqual({ updated: 42 });
    expect(bb.calls.some((c) => c.method === 'POST')).toBe(false);
    expect(bb.calls.find((c) => c.method === 'PUT').path).toContain('/comments/42');
  });

  it('ignores events it caused itself', async () => {
    const bb = bitbucket();
    expect(
      await handlePullRequest(
        { ...event, selfGenerated: true },
        { bitbucket: bb.fn, review: async () => review, jiraBase: () => undefined },
      ),
    ).toEqual({ skipped: 'self-generated' });
    expect(bb.calls).toEqual([]);
  });
});
