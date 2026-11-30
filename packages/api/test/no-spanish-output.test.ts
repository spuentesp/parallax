// Guard: no Spanish in user-facing API output. Judges read these responses
// through the Jira panel, the MCP tools, PR comments and the web console, and
// Codegeist wants plain English there. The representative assessments come
// from the real write path (route + worker + persisted report); the mock Lain
// adapter sits only at the process edge.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema.js';
import { buildApp } from '../src/server.js';

const SHAS = {
  ordersBase: 'b5bf29ad1d5d6b84ef9655ee7a035a4a5c8523cf',
  ordersS1: 'afece2321df86647a31d073a2e3cadb50e13d42e',
  billing: '972651746b73f234031e3eae3c7b71b5d255d0ef',
  reports: '06f27bd72248a3c8513bc58807d98de15c286b8c',
};

// Accented characters or one of the Spanish words that have leaked into
// coverage summaries, UI copy and error messages. The engine's reason labels
// ("failed", "excluded", "unreviewed") are identifiers and stay as they are.
const SPANISH =
  /[áéíóúñ¿¡]|\b(revisad[oa]s?|cobertura|ningun[oa]s?|omitid[oa]s?|parcial|autoriza|incompleta|vacío|concluir|ausencia|está|están|también|explicación|evaluación|configuración|información|resultado|puede|modifica|analizador|detectaron|encontraron|fuente)\b|sin datos/i;

describe('no Spanish in user-facing API output', () => {
  let dir: string;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'parallax-english-out-'));
    app = await buildApp({
      port: 0,
      databasePath: join(dir, 'p.db'),
      lainAdapter: 'mock',
      mcpTransport: 'stdio',
      authTokens: [{ token: 't', orgId: 'org_demo', scopes: ['read', 'write', 'publish'] }],
      webBundlePath: join(dir, 'web'),
    });
    await app.db
      .insert(schema.workspace)
      .values({ id: 'org_demo', name: 'Demo', description: null, createdAt: Date.now() });
    for (const [name, sha] of Object.entries({
      orders: SHAS.ordersBase,
      billing: SHAS.billing,
      reports: SHAS.reports,
    })) {
      await app.db.insert(schema.repo).values({
        id: `repo_${name}`,
        workspaceId: 'org_demo',
        uri: `fixture/${name}`,
        sha,
        local: null,
        createdAt: Date.now(),
      });
    }
  });
  afterEach(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const auth = { authorization: 'Bearer t' };
  const body = { repo: 'orders', base: SHAS.ordersBase, head: SHAS.ordersS1, orgId: 'org_demo' };

  async function assess(payload: Record<string, unknown>) {
    const created = await app.inject({
      method: 'POST',
      url: '/api/assessments',
      headers: auth,
      payload,
    });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { assessment: { id: string } }).assessment.id;
    await app.assessmentWorker.run(id);
    return id;
  }

  it('the assessment report response is plain English', async () => {
    const id = await assess(body);
    const r = await app.inject({ method: 'GET', url: `/api/assessments/${id}`, headers: auth });
    expect(r.statusCode).toBe(200);
    const text = JSON.stringify(r.json());
    expect(text).not.toMatch(SPANISH);
    // The scan reads real content, not an empty shell.
    expect(text).toMatch(/reviewed:/);
  });

  it('the coverage summary with a manifest exclusion is plain English', async () => {
    const id = await assess({ ...body, excludeRepos: ['billing'] });
    const r = await app.inject({ method: 'GET', url: `/api/assessments/${id}`, headers: auth });
    const text = JSON.stringify(r.json());
    expect(text).not.toMatch(SPANISH);
    expect(text).toMatch(/not reviewed:/);
    expect(text).toMatch(/does not prove there is no impact/);
  });

  it('the PR comment preview is plain English', async () => {
    const id = await assess({ ...body, excludeRepos: ['billing'] });
    const r = await app.inject({
      method: 'GET',
      url: `/api/assessments/${id}/comment-preview`,
      headers: auth,
    });
    expect(r.statusCode).toBe(200);
    const text = JSON.stringify(r.json());
    expect(text).not.toMatch(SPANISH);
    expect(text).toMatch(/[Cc]overage/);
  });
});
