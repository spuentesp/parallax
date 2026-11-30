// Rutas de anotaciones de servicios: la app Jira/Confluence escribe lo que leyó
// de Confluence (POST, scope `annotate`) y cualquier app con `read` lo lee (GET).
// El estado bajo test llega siempre por el camino real de escritura (POST);
// sólo se siembra infraestructura (workspaces), como en los demás tests de rutas.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as schema from '../src/db/schema.js';
import { buildApp } from '../src/server.js';

describe('annotation routes', () => {
  let dir: string;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'parallax-annotations-'));
    app = await buildApp({
      port: 0,
      databasePath: join(dir, 'p.db'),
      lainAdapter: 'mock',
      mcpTransport: 'stdio',
      authTokens: [
        { token: 'ro', orgId: 'org_demo', scopes: ['read'] },
        { token: 'ann', orgId: 'org_demo', scopes: ['annotate'] },
        { token: 'other', orgId: 'org_other', scopes: ['read', 'annotate'] },
        // Production tokens use an org that is not a workspace ("demo").
        { token: 'nows', orgId: 'org_without_workspace', scopes: ['read', 'annotate'] },
      ],
      webBundlePath: join(dir, 'web'),
    });
    for (const id of ['org_demo', 'org_other']) {
      await app.db
        .insert(schema.workspace)
        .values({ id, name: id, description: null, createdAt: Date.now() });
    }
  });
  afterEach(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const ro = { authorization: 'Bearer ro' };
  const ann = { authorization: 'Bearer ann' };
  const other = { authorization: 'Bearer other' };

  const entry = (
    service: string,
    owner: string,
    readAt?: number,
    sourceUrl?: string,
    sourceSite?: string,
  ) => ({
    service,
    annotations: { owner, criticality: 'High' },
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(sourceSite ? { sourceSite } : {}),
    ...(readAt === undefined ? {} : { readAt }),
  });

  it('stores and serves annotations for a token whose org is not a workspace', async () => {
    const h = { authorization: 'Bearer nows' };
    const post = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: h,
      payload: { annotations: [entry('nemoclaw', 'Platform team')] },
    });
    expect(post.statusCode).toBe(200);
    const got = await app.inject({ method: 'GET', url: '/api/annotations', headers: h });
    expect(got.json().annotations.map((a: { service: string }) => a.service)).toEqual(['nemoclaw']);
  });

  it('POST /api/annotations requires a token and the `annotate` scope', async () => {
    const noAuth = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      payload: { annotations: [entry('nemoclaw', 'Platform team')] },
    });
    expect(noAuth.statusCode).toBe(401);

    // El token de sólo lectura existente no se amplía en silencio: sigue sin poder escribir.
    const readOnly = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: ro,
      payload: { annotations: [entry('nemoclaw', 'Platform team')] },
    });
    expect(readOnly.statusCode).toBe(403);
  });

  it('POST rejects an invalid body with 400', async () => {
    const r = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: ann,
      payload: { annotations: [{ annotations: { owner: 'x' } }] },
    });
    expect(r.statusCode).toBe(400);
  });

  it('stores annotations through the real write path and reads them back with a read token', async () => {
    const post = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: ann,
      payload: {
        annotations: [
          entry(
            'nemoclaw',
            'Platform team',
            1000,
            'https://demo.atlassian.net/wiki/spaces/DOCS/pages/100/nemoclaw',
            'demo-cloud-id',
          ),
          entry('openshell-sdk', 'SDK team', 1000),
        ],
      },
    });
    expect(post.statusCode).toBe(200);
    expect(post.json()).toEqual({ stored: ['nemoclaw', 'openshell-sdk'], skipped: [] });

    const get = await app.inject({ method: 'GET', url: '/api/annotations', headers: ro });
    expect(get.statusCode).toBe(200);
    const { annotations } = get.json() as {
      annotations: Array<{
        service: string;
        annotations: Record<string, string>;
        sourceUrl: string | null;
        sourceSite: string | null;
        readAt: number;
      }>;
    };
    expect(annotations).toHaveLength(2);
    const nemoclaw = annotations.find((a) => a.service === 'nemoclaw');
    expect(nemoclaw?.annotations).toEqual({ owner: 'Platform team', criticality: 'High' });
    expect(nemoclaw?.sourceUrl).toBe(
      'https://demo.atlassian.net/wiki/spaces/DOCS/pages/100/nemoclaw',
    );
    expect(nemoclaw?.sourceSite).toBe('demo-cloud-id');
    expect(nemoclaw?.readAt).toBe(1000);
    expect(annotations.find((a) => a.service === 'openshell-sdk')?.sourceSite).toBeNull();
  });

  it('clamps a far-future client readAt to the server now, so it cannot block a later real read', async () => {
    const farFuture = Date.now() + 100 * 365 * 24 * 3600 * 1000;
    const first = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: ann,
      payload: { annotations: [entry('nemoclaw', 'Future owner', farFuture)] },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ stored: ['nemoclaw'], skipped: [] });

    // Lo almacenado queda en el presente del servidor, no en el futuro que envió el cliente.
    const get1 = await app.inject({
      method: 'GET',
      url: '/api/annotations?services=nemoclaw',
      headers: ro,
    });
    const stored1 = (get1.json() as { annotations: Array<{ readAt: number }> }).annotations[0];
    expect(stored1?.readAt).toBeLessThanOrEqual(Date.now());
    expect(stored1?.readAt).toBeLessThan(farFuture);

    // Una lectura real posterior (readAt = ahora del servidor) sí sobrescribe: el
    // readAt futuro no puede bloquearla.
    await new Promise((r) => setTimeout(r, 5));
    const second = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: ann,
      payload: { annotations: [entry('nemoclaw', 'Real owner')] },
    });
    expect(second.json()).toEqual({ stored: ['nemoclaw'], skipped: [] });

    const get2 = await app.inject({
      method: 'GET',
      url: '/api/annotations?services=nemoclaw',
      headers: ro,
    });
    const stored2 = (
      get2.json() as { annotations: Array<{ annotations: { owner: string }; readAt: number }> }
    ).annotations[0];
    expect(stored2?.annotations.owner).toBe('Real owner');
    expect(stored2?.readAt).toBeLessThanOrEqual(Date.now());
  });

  it('only overwrites with a newer read: an older readAt is skipped, a newer one wins', async () => {
    const first = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: ann,
      payload: { annotations: [entry('nemoclaw', 'Platform team', 1000)] },
    });
    expect(first.json()).toEqual({ stored: ['nemoclaw'], skipped: [] });

    // Lectura más vieja: no pisa lo almacenado.
    const older = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: ann,
      payload: { annotations: [entry('nemoclaw', 'Someone else', 500)] },
    });
    expect(older.json()).toEqual({ stored: [], skipped: ['nemoclaw'] });

    // La misma lectura tampoco pisa (readAt igual no es "más nueva").
    const same = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: ann,
      payload: { annotations: [entry('nemoclaw', 'Someone else', 1000)] },
    });
    expect(same.json()).toEqual({ stored: [], skipped: ['nemoclaw'] });

    // Lectura más nueva: sí sobrescribe.
    const newer = await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: ann,
      payload: { annotations: [entry('nemoclaw', 'New owner', 2000)] },
    });
    expect(newer.json()).toEqual({ stored: ['nemoclaw'], skipped: [] });

    const get = await app.inject({
      method: 'GET',
      url: '/api/annotations?services=nemoclaw',
      headers: ro,
    });
    const { annotations } = get.json() as {
      annotations: Array<{ service: string; annotations: Record<string, string>; readAt: number }>;
    };
    expect(annotations).toHaveLength(1);
    expect(annotations[0]?.annotations.owner).toBe('New owner');
    expect(annotations[0]?.readAt).toBe(2000);
  });

  it('GET filters by ?services= and never leaks another organization', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: ann,
      payload: {
        annotations: [
          entry('nemoclaw', 'Platform team', 1000),
          entry('openshell-sdk', 'SDK team', 1000),
        ],
      },
    });
    // Otro org escribe las suyas: no deben mezclarse.
    await app.inject({
      method: 'POST',
      url: '/api/annotations',
      headers: other,
      payload: { annotations: [entry('nemoclaw', 'Other org owner', 1000)] },
    });

    const filtered = await app.inject({
      method: 'GET',
      url: '/api/annotations?services=openshell-sdk',
      headers: ro,
    });
    const filteredBody = filtered.json() as { annotations: Array<{ service: string }> };
    expect(filteredBody.annotations.map((a) => a.service)).toEqual(['openshell-sdk']);

    const otherView = await app.inject({ method: 'GET', url: '/api/annotations', headers: other });
    const otherBody = otherView.json() as {
      annotations: Array<{ service: string; annotations: Record<string, string> }>;
    };
    expect(otherBody.annotations).toHaveLength(1);
    expect(otherBody.annotations[0]?.annotations.owner).toBe('Other org owner');
  });

  it('a token with only `annotate` cannot read, and one with only `read` cannot write other routes', async () => {
    // `annotate` no abre nada más: ni siquiera la lectura de anotaciones.
    const get = await app.inject({ method: 'GET', url: '/api/annotations', headers: ann });
    expect(get.statusCode).toBe(403);
    // Y el token de lectura no puede escribir assessments.
    const write = await app.inject({
      method: 'POST',
      url: '/api/assessments',
      headers: ro,
      payload: { repo: 'x', base: 'a'.repeat(40), head: 'b'.repeat(40), orgId: 'org_demo' },
    });
    expect(write.statusCode).toBe(403);
  });
});
