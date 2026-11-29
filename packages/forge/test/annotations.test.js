// Annotation sync: the Jira/Confluence app sends the annotations it reads from
// Confluence to the Parallax server (POST /api/annotations, scope `annotate`),
// and reviewCommits (the Bitbucket path, no Confluence context) reads them back
// from the server (GET /api/annotations) so the comment can name who to talk to.
// Only the process edge is faked: @forge/api (fetch + requestConfluence).
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ fetch: undefined, cf: undefined, posts: [] }));

vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({ requestConfluence: (path, init) => h.cf?.(path, init) }),
  },
  route: (strings, ...values) =>
    strings.reduce(
      (acc, s, i) => acc + s + (i < values.length ? encodeURIComponent(String(values[i])) : ''),
      '',
    ),
  assumeTrustedRoute: (x) => x,
  fetch: (url, init) => {
    if (!h.fetch) throw new Error('fetch not set in this test');
    return h.fetch(url, init);
  },
}));

const {
  annotationEntries,
  mergeStoredAnnotations,
  nodeImpact,
  reviewCommits,
  sourceSiteOf,
  syncAnnotations,
} = await import('../src/index.js');

const BACKEND = 'https://marbled-river-9619.fly.dev';
const PAGE_URL =
  'https://demo.atlassian.net/wiki/spaces/DOCS/pages/100/Service_architecture:_nemoclaw';

// A Confluence page body whose "Human notes" details macro carries Owner + Criticality.
const STORAGE = `<ac:structured-macro ac:name="details"><ac:rich-text-body><table><tbody><tr><th>Owner</th><td>Platform team</td></tr><tr><th>Criticality</th><td>High</td></tr></tbody></table></ac:rich-text-body></ac:structured-macro>`;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// The Parallax server the app calls: workspaces, briefing, node impact, stored
// annotations, and the POST /api/annotations write (captured in h.posts).
function fakeServer(storedAnnotations = []) {
  h.posts = [];
  h.fetch = async (url, init) => {
    const u = String(url);
    if (init?.method === 'POST') {
      h.posts.push({ url: u, init });
      return json({ stored: ['nemoclaw'], skipped: [] });
    }
    if (u === `${BACKEND}/api/workspaces`)
      return json({
        workspaces: [
          {
            id: 'ws1',
            name: 'WS',
            description: '',
            repoCount: 1,
            repos: [{ id: 'r1', uri: 'fixture/openshell', sha: 'abc' }],
          },
        ],
      });
    if (u.includes('/map/briefing'))
      return json({
        briefing: {
          repos: [{ services: [{ id: 'svc:openshell-gateway', name: 'openshell-gateway' }] }],
        },
      });
    if (u.includes('/map/search')) return json({ results: [] });
    if (u.includes('/map/node'))
      return json({
        detail: {
          node: {
            id: 'svc:openshell-gateway',
            label: 'openshell-gateway',
            kind: 'service',
            meta: {},
          },
          endpointCount: 2,
          consumers: [
            {
              peer: { label: 'nemoclaw', meta: { repo: 'NemoClaw' } },
              edge: { provenance: 'deterministic', count: 3, confidence: 1, sites: [] },
              links: [],
            },
          ],
          providers: [],
          children: [],
        },
      });
    if (u.includes('/api/assessments')) return json({ assessments: [] });
    if (u.includes('/api/annotations')) return json({ annotations: storedAnnotations });
    throw new Error(`unexpected GET ${u}`);
  };
}

// Confluence as the invoking user: the nemoclaw service page exists and carries annotations.
function fakeConfluence() {
  h.cf = async (path) => {
    if (String(path).includes('/wiki/api/v2/pages')) {
      return json({
        results: [
          {
            id: '100',
            body: { storage: { value: STORAGE } },
            _links: { webui: '/spaces/DOCS/pages/100/Service_architecture:_nemoclaw' },
          },
        ],
        _links: { base: 'https://demo.atlassian.net/wiki' },
      });
    }
    return { ok: false, status: 404 };
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('annotationEntries', () => {
  it('maps lookup results to POST entries, skipping services with nothing written', () => {
    const entries = annotationEntries(
      ['nemoclaw', 'sdk', 'ghost'],
      [
        { pageUrl: PAGE_URL, annotations: { owner: 'Platform team', criticality: 'High' } },
        { pageUrl: null, annotations: null },
        null,
      ],
      1234,
    );
    expect(entries).toEqual([
      {
        service: 'nemoclaw',
        annotations: { owner: 'Platform team', criticality: 'High' },
        sourceUrl: PAGE_URL,
        readAt: 1234,
      },
    ]);
  });

  it('includes the source site (cloud id) from the Forge context when given', () => {
    const entries = annotationEntries(
      ['nemoclaw'],
      [{ pageUrl: PAGE_URL, annotations: { owner: 'Platform team' } }],
      1234,
      'demo-cloud-id',
    );
    expect(entries).toEqual([
      {
        service: 'nemoclaw',
        annotations: { owner: 'Platform team' },
        sourceUrl: PAGE_URL,
        sourceSite: 'demo-cloud-id',
        readAt: 1234,
      },
    ]);
  });
});

describe('sourceSiteOf', () => {
  it('prefers the cloud id, falls back to the site URL, else null', () => {
    expect(sourceSiteOf({ cloudId: 'cloud-1', siteUrl: 'https://demo.atlassian.net' })).toBe(
      'cloud-1',
    );
    expect(sourceSiteOf({ siteUrl: 'https://demo.atlassian.net' })).toBe(
      'https://demo.atlassian.net',
    );
    expect(sourceSiteOf(undefined)).toBeNull();
    expect(sourceSiteOf({})).toBeNull();
  });
});

describe('syncAnnotations', () => {
  it('POSTs the entries to /api/annotations with the annotate token, not the read token', async () => {
    vi.stubEnv('PARALLAX_TOKEN', 'ro-token');
    vi.stubEnv('PARALLAX_ANNOTATE_TOKEN', 'ann-token');
    fakeServer();
    const result = await syncAnnotations([
      {
        service: 'nemoclaw',
        annotations: { owner: 'Platform team' },
        sourceUrl: PAGE_URL,
        readAt: 5,
      },
    ]);
    expect(result).toEqual({ stored: ['nemoclaw'], skipped: [] });
    expect(h.posts).toHaveLength(1);
    expect(h.posts[0].url).toBe(`${BACKEND}/api/annotations`);
    const headers = h.posts[0].init?.headers;
    expect(headers.Authorization).toBe('Bearer ann-token');
    expect(JSON.parse(String(h.posts[0].init?.body))).toEqual({
      annotations: [
        {
          service: 'nemoclaw',
          annotations: { owner: 'Platform team' },
          sourceUrl: PAGE_URL,
          readAt: 5,
        },
      ],
    });
  });

  it('does nothing when PARALLAX_ANNOTATE_TOKEN is not configured', async () => {
    vi.stubEnv('PARALLAX_TOKEN', 'ro-token');
    vi.stubEnv('PARALLAX_ANNOTATE_TOKEN', '');
    fakeServer();
    const result = await syncAnnotations([{ service: 'nemoclaw', annotations: { owner: 'x' } }]);
    expect(result.skipped).toMatch(/PARALLAX_ANNOTATE_TOKEN/);
    expect(h.posts).toHaveLength(0);
  });

  it('never throws: a server error is returned, the caller continues', async () => {
    vi.stubEnv('PARALLAX_TOKEN', 'ro-token');
    vi.stubEnv('PARALLAX_ANNOTATE_TOKEN', 'ann-token');
    h.posts = [];
    h.fetch = async () => json({ detail: 'boom' }, 500);
    const result = await syncAnnotations([{ service: 'nemoclaw', annotations: { owner: 'x' } }]);
    expect(result.error).toMatch(/HTTP 500/);
  });
});

describe('reviewCommits (Bitbucket path, no Confluence)', () => {
  it('merges the annotations stored on the server and returns contacts with their source', async () => {
    vi.stubEnv('PARALLAX_TOKEN', 'ro-token');
    vi.stubEnv('PARALLAX_ANNOTATE_TOKEN', 'ann-token');
    fakeServer([
      {
        service: 'nemoclaw',
        annotations: { owner: 'Platform team', criticality: 'High' },
        sourceUrl: PAGE_URL,
        readAt: 42,
        updatedAt: 42,
      },
    ]);
    // No Confluence here: the page lookup fails, as in a Bitbucket workspace.
    h.cf = async () => ({ ok: false, status: 404 });

    const review = await reviewCommits({
      text: 'Change openshell-gateway sandbox limits',
      repo: 'openshell',
      head: 'a5ec25f9ab7f',
      base: 'd4e32263eb45',
    });

    expect(review.error).toBeUndefined();
    expect(review.contacts).toEqual([
      { service: 'nemoclaw', owner: 'Platform team', criticality: 'High', sourceUrl: PAGE_URL },
    ]);
    const consumer = review.expected.targets[0].consumers[0];
    expect(consumer.service).toBe('nemoclaw');
    expect(consumer.annotations).toEqual({ owner: 'Platform team', criticality: 'High' });
    expect(consumer.confluencePage).toBe(PAGE_URL);
    expect(review.nextSteps).toContain(
      'Talk to Platform team (owns nemoclaw, high criticality) before this ships.',
    );
    // The prediction still reports that these commits were never analysed.
    expect(review.pullRequest.note).toMatch(/not been analysed/);
  });

  it('returns no contacts when the server has none for the consumers', async () => {
    vi.stubEnv('PARALLAX_TOKEN', 'ro-token');
    vi.stubEnv('PARALLAX_ANNOTATE_TOKEN', 'ann-token');
    fakeServer([]);
    h.cf = async () => ({ ok: false, status: 404 });
    const review = await reviewCommits({
      text: 'Change openshell-gateway sandbox limits',
      repo: 'openshell',
      head: 'a5ec25f9ab7f',
      base: 'd4e32263eb45',
    });
    expect(review.contacts).toEqual([]);
    expect((review.nextSteps ?? []).some((s) => s.startsWith('Talk to'))).toBe(false);
  });
});

describe('mergeStoredAnnotations', () => {
  it('keeps a live Confluence read over the stored copy', async () => {
    vi.stubEnv('PARALLAX_TOKEN', 'ro-token');
    fakeServer([
      {
        service: 'nemoclaw',
        annotations: { owner: 'Stored owner' },
        sourceUrl: PAGE_URL,
        readAt: 1,
        updatedAt: 1,
      },
    ]);
    const expected = {
      targets: [
        {
          node: { nodeId: 'svc:x', label: 'x', kind: 'service' },
          consumers: [
            { service: 'nemoclaw', annotations: { owner: 'Live owner' }, confluencePage: PAGE_URL },
          ],
        },
      ],
    };
    const merged = await mergeStoredAnnotations(expected);
    expect(merged.targets[0].consumers[0].annotations).toEqual({ owner: 'Live owner' });
  });
});

describe('nodeImpact (Jira panel path)', () => {
  it('reads the Confluence page, syncs what it read to the server, and still answers when the sync fails', async () => {
    vi.stubEnv('PARALLAX_TOKEN', 'ro-token');
    vi.stubEnv('PARALLAX_ANNOTATE_TOKEN', 'ann-token');
    fakeConfluence();
    // The sync POST fails: the panel answer must be unaffected.
    h.posts = [];
    h.fetch = async (url, init) => {
      const u = String(url);
      if (init?.method === 'POST') {
        h.posts.push({ url: u, init });
        return json({ detail: 'boom' }, 500);
      }
      if (u.includes('/map/node'))
        return json({
          detail: {
            node: {
              id: 'svc:openshell-gateway',
              label: 'openshell-gateway',
              kind: 'service',
              meta: {},
            },
            endpointCount: 2,
            consumers: [
              {
                peer: { label: 'nemoclaw', meta: { repo: 'NemoClaw' } },
                edge: { provenance: 'deterministic', count: 3, confidence: 1, sites: [] },
                links: [],
              },
            ],
            providers: [],
            children: [],
          },
        });
      throw new Error(`unexpected GET ${u}`);
    };

    const result = await nodeImpact(
      { workspaceId: 'ws1', nodeId: 'svc:openshell-gateway' },
      { cloudId: 'demo-cloud-id', siteUrl: 'https://demo.atlassian.net' },
    );
    expect(result.error).toBeUndefined();
    const consumer = result.consumers[0];
    expect(consumer.service).toBe('nemoclaw');
    expect(consumer.annotations).toEqual({ owner: 'Platform team', criticality: 'High' });
    expect(consumer.confluencePage).toBe(PAGE_URL);
    // The read annotations were still sent (best effort) with the annotate token,
    // and carry the source site from the Forge context.
    expect(h.posts).toHaveLength(1);
    const headers = h.posts[0].init?.headers;
    expect(headers.Authorization).toBe('Bearer ann-token');
    const body = JSON.parse(String(h.posts[0].init?.body));
    expect(body.annotations).toEqual([
      {
        service: 'nemoclaw',
        annotations: { owner: 'Platform team', criticality: 'High' },
        sourceUrl: PAGE_URL,
        sourceSite: 'demo-cloud-id',
        readAt: expect.any(Number),
      },
    ]);
  });
});
