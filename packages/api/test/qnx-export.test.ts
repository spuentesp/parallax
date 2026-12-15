// Tests for QNX contract snapshot export (JSON + Mermaid) and snapshot diffing.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  QnxContractSnapshotSchema,
  QnxMermaidExportSchema,
  QnxSnapshotDiffSchema,
} from '@parallax/shared/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LainCallError } from '../src/lain-adapter/errors.js';
import { createLainMock } from '../src/lain-adapter/mock.js';
import type { LainAdapter } from '../src/lain-adapter/types.js';
import { buildApp } from '../src/server.js';

interface RawFixture {
  hubs: Array<{
    name: string;
    service: string;
    servers: Array<Record<string, unknown>>;
    clients: Array<Record<string, unknown>>;
    payload: Array<{
      schema: string;
      defined_in: string;
      conditional: boolean;
      fields: Array<{ path: string; type: string }>;
      copies: string[];
    }>;
    waitfor: Array<Record<string, unknown>>;
    image: Array<Record<string, unknown>>;
  }>;
  unresolved: Array<Record<string, unknown>>;
}

const FIXTURE: RawFixture = JSON.parse(
  readFileSync(new URL('./fixtures/lain-qnx-ipc-map.json', import.meta.url), 'utf8'),
);

function engineFor(data: RawFixture): LainAdapter {
  return {
    ...createLainMock(),
    getQnxIpcMap: async () => ({ hubs: data.hubs, unresolved: data.unresolved }),
  };
}

function unsupportedEngine(): LainAdapter {
  return {
    ...createLainMock(),
    getQnxIpcMap: async () => {
      throw LainCallError.parse({
        code: 'LainUnavailable',
        message: 'JSON-RPC error -32601: Unknown tool: get_qnx_ipc_map',
      });
    },
  };
}

describe('QNX contract snapshot export and diff', () => {
  let dir: string;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let wsQnx: string;
  let wsOld: string;
  const READ = { authorization: 'Bearer read-tok' };
  const WRITE = { authorization: 'Bearer write-tok' };
  const engines = new Map<string, LainAdapter>();

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'parallax-qnx-export-'));
    engines.clear();
    app = await buildApp({
      port: 0,
      databasePath: join(dir, 'p.db'),
      lainAdapter: 'mock',
      mcpTransport: 'stdio',
      authTokens: [
        { token: 'read-tok', orgId: 'o', scopes: ['read'] },
        { token: 'write-tok', orgId: 'o', scopes: ['read', 'write'] },
      ],
      webBundlePath: dir,
    });
    app.lainClientFor = async (cfg) => {
      const adapter = engines.get(cfg.lainUrl);
      if (!adapter) throw new Error(`unexpected engine URL: ${cfg.lainUrl}`);
      return adapter;
    };

    const r1 = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      headers: WRITE,
      payload: { name: 'QNX Fixture', lainUrl: 'http://engine-qnx.test/mcp' },
    });
    wsQnx = (r1.json() as { workspace: { id: string } }).workspace.id;
    await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsQnx}/repos`,
      headers: WRITE,
      payload: { uri: 'https://gitlab.com/qnx/projects/rpi-gpio.git', sha: '880d66fe' },
    });

    const r2 = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      headers: WRITE,
      payload: { name: 'Legacy', lainUrl: 'http://engine-old.test/mcp' },
    });
    wsOld = (r2.json() as { workspace: { id: string } }).workspace.id;

    engines.set('http://engine-qnx.test/mcp', engineFor(FIXTURE));
    engines.set('http://engine-old.test/mcp', unsupportedEngine());
  });

  afterEach(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('exports a deterministic, versionable JSON contract snapshot with layout hashes and copied headers', async () => {
    const res1 = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/export`,
      headers: READ,
    });
    const res2 = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/export?format=json`,
      headers: READ,
    });
    expect(res1.statusCode).toBe(200);
    expect(res2.statusCode).toBe(200);
    expect(res1.body).toBe(res2.body);

    const snap = QnxContractSnapshotSchema.parse(res1.json());
    expect(snap.schema_version).toBe(1);
    expect(snap.workspace).toEqual({ id: wsQnx, name: 'QNX Fixture' });
    expect(snap.repos).toEqual([
      expect.objectContaining({
        uri: 'https://gitlab.com/qnx/projects/rpi-gpio.git',
        sha: '880d66fe',
      }),
    ]);
    expect(snap.paths.map((p) => p.path)).toEqual(['/dev/name/local/brake', '/dev/sensor']);
    const brakeStruct = snap.paths[0]?.structs[0];
    expect(brakeStruct?.schema).toBe('sensor_msg_t');
    expect(brakeStruct?.layout_hash).toMatch(/^[0-9a-f]{16}$/);
    expect(snap.copied_headers).toEqual([
      {
        struct: 'sensor_msg_t',
        canonical_header: 'msg-contracts/include/sensor_msg.h',
        copies: ['telemetry-client/include/telemetry_msg.h'],
        paths: ['/dev/name/local/brake'],
      },
    ]);
    expect(snap.unresolved_calls).toBe(5);
    expect(snap.complete).toBe(false);
    expect(snap.caveats.join(' ')).toMatch(/Only C/i);
    expect(snap.caveats.join(' ')).not.toMatch(/\bsafe\b|nothing breaks/i);
  });

  it('exports a Mermaid flowchart showing servers, paths, clients, associations, prefix inference, and waitfor', async () => {
    const withPrefixAndWait: RawFixture = {
      ...FIXTURE,
      hubs: FIXTURE.hubs.map((h) =>
        h.name === '/dev/sensor'
          ? {
              ...h,
              clients: [
                ...h.clients,
                {
                  association: 'local_copy',
                  binding: 'prefix',
                  confidence: 0.7,
                  id: 'p1',
                  line: 40,
                  opens: '/dev/sensor/sub',
                  path: 'src/sub.c',
                  repo: 'sub-client',
                  service: 'sub-client',
                  site_kind: 'send',
                  struct: 'sensor_msg_t',
                },
              ],
              waitfor: [
                {
                  binary: 'devc-sensor',
                  buildfile: 'rpi4.build',
                  line: 15,
                  site: 'wf1',
                },
              ],
            }
          : h,
      ),
    };
    engines.set('http://engine-qnx.test/mcp', engineFor(withPrefixAndWait));

    const res = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/export?format=mermaid`,
      headers: READ,
    });
    expect(res.statusCode).toBe(200);
    const out = QnxMermaidExportSchema.parse(res.json());
    expect(out.mermaid).toMatch(/^flowchart LR\n/);
    expect(out.mermaid).toContain('/dev/sensor');
    expect(out.mermaid).toContain('shared header');
    expect(out.mermaid).toContain('own copy');
    expect(out.mermaid).toMatch(/prefix.*0\.70/);
    expect(out.mermaid).toContain('waitfor');
    expect(out.unresolved_calls).toBe(5);
    expect(out.complete).toBe(false);
  });

  it('diffs a committed baseline snapshot against a live engine with layout, path, and copy changes', async () => {
    const baseRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/export`,
      headers: READ,
    });
    const baseline = QnxContractSnapshotSchema.parse(baseRes.json());

    // Mutate the live engine: insert a field in sensor_msg_t, add a copy, add /dev/extra.
    const nextData: RawFixture = {
      ...FIXTURE,
      hubs: [
        ...FIXTURE.hubs.map((h) => ({
          ...h,
          payload: h.payload.map((p) =>
            p.schema === 'sensor_msg_t'
              ? {
                  ...p,
                  fields: [
                    ...p.fields.slice(0, 1),
                    { path: 'flags', type: 'uint32_t' },
                    ...p.fields.slice(1),
                  ],
                  copies:
                    h.name === '/dev/sensor' ? ['brake-client/include/local_copy.h'] : p.copies,
                }
              : p,
          ),
        })),
        {
          name: '/dev/extra',
          service: 'extra-resmgr',
          servers: [],
          clients: [],
          payload: [],
          waitfor: [],
          image: [],
        },
      ],
    };
    engines.set('http://engine-qnx.test/mcp', engineFor(nextData));

    const diffRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsQnx}/qnx/diff`,
      headers: READ,
      payload: { baseline },
    });
    expect(diffRes.statusCode).toBe(200);
    const diff = QnxSnapshotDiffSchema.parse(diffRes.json());
    expect(diff.added_paths).toEqual(['/dev/extra']);
    expect(diff.removed_paths).toEqual([]);
    expect(diff.layout_changes).toHaveLength(2);
    expect(diff.layout_changes[0]?.old_hash).not.toBe(diff.layout_changes[0]?.new_hash);
    expect(diff.layout_changes[0]?.fields_new).toContain('flags uint32_t');
    expect(diff.added_copies).toEqual([
      { struct: 'sensor_msg_t', copy: 'brake-client/include/local_copy.h' },
    ]);
    expect(diff.complete).toBe(false);
    expect(diff.summary).not.toMatch(/\bsafe\b|nothing breaks/i);
  });

  it('returns 501 QnxNotSupported on legacy engines for both /qnx/export and /qnx/diff', async () => {
    const baseRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/export`,
      headers: READ,
    });
    const baseline = baseRes.json();

    const exp = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsOld}/qnx/export`,
      headers: READ,
    });
    expect(exp.statusCode).toBe(501);
    expect(exp.json()).toMatchObject({ code: 'QnxNotSupported' });

    const diff = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsOld}/qnx/diff`,
      headers: READ,
      payload: { baseline },
    });
    expect(diff.statusCode).toBe(501);
    expect(diff.json()).toMatchObject({ code: 'QnxNotSupported' });
  });
});
