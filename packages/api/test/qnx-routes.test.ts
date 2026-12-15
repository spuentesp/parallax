// Tests for the shared QNX module and GET /api/workspaces/:id/qnx/{map,impact} routes.
// Uses the real engine fixture (lain-qnx-ipc-map.json) and overrides only the engine edge.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { QnxHubSchema } from '@parallax/shared/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDispatcher } from '../src/agent/dispatcher.js';
import { LainCallError } from '../src/lain-adapter/errors.js';
import { createLainMock } from '../src/lain-adapter/mock.js';
import type { LainAdapter, QnxMapArgs } from '../src/lain-adapter/types.js';
import { buildApp } from '../src/server.js';

interface RawFixture {
  hubs: Array<{
    name: string;
    service: string;
    servers: Array<Record<string, unknown>>;
    clients: Array<Record<string, unknown>>;
    payload: Array<Record<string, unknown>>;
    waitfor: Array<Record<string, unknown>>;
    image: Array<Record<string, unknown>>;
  }>;
  unresolved: Array<Record<string, unknown>>;
  scope: Record<string, unknown>;
}

const FIXTURE: RawFixture = JSON.parse(
  readFileSync(new URL('./fixtures/lain-qnx-ipc-map.json', import.meta.url), 'utf8'),
);

function fixtureEngine(
  data: RawFixture = FIXTURE,
  onCall?: (req: QnxMapArgs) => void,
): LainAdapter {
  return {
    ...createLainMock(),
    getQnxIpcMap: async (req) => {
      onCall?.(req);
      const prefix = req.path_prefix ?? '';
      const repo = req.repo;
      const hubs = data.hubs.filter((h) => {
        if (!h.name.startsWith(prefix)) return false;
        if (!repo) return true;
        const prov = h.servers.some((s) => s.repo === repo);
        const cons = h.clients.some((c) => c.repo === repo);
        return prov || cons;
      });
      const unresolved = repo ? data.unresolved.filter((u) => u.repo === repo) : data.unresolved;
      return { hubs, unresolved };
    },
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

describe('QnxHubSchema waitfor and image fields', () => {
  it('preserves waitfor and image entries from the engine payload', () => {
    const parsed = QnxHubSchema.parse({
      ...FIXTURE.hubs[0],
      waitfor: [
        {
          binary: 'devc-sensor',
          buildfile: 'snippets/rpi4/post_start.~10.hardware',
          line: 27,
          site: 'rpi:Function:post_start:qnx-waitfor:27',
        },
      ],
      image: [
        {
          target: '/bin/devc-sensor',
          buildfile: 'rpi4.build',
          line: 14,
          site: 'rpi:Function:rpi4.build:qnx-image:14',
        },
      ],
    });
    expect(parsed.waitfor).toEqual([
      {
        binary: 'devc-sensor',
        buildfile: 'snippets/rpi4/post_start.~10.hardware',
        line: 27,
        site: 'rpi:Function:post_start:qnx-waitfor:27',
      },
    ]);
    expect(parsed.image).toEqual([
      {
        target: '/bin/devc-sensor',
        buildfile: 'rpi4.build',
        line: 14,
        site: 'rpi:Function:rpi4.build:qnx-image:14',
      },
    ]);
  });
});

describe('QNX API routes', () => {
  let dir: string;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let wsQnx: string;
  let wsOld: string;
  const READ = { authorization: 'Bearer read-tok' };
  const WRITE = { authorization: 'Bearer write-tok' };
  const engines = new Map<string, LainAdapter>();
  const seenCalls: Array<{ url: string; req: QnxMapArgs }> = [];

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'parallax-qnx-routes-'));
    engines.clear();
    seenCalls.length = 0;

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
      payload: { name: 'QNX cluster', lainUrl: 'http://engine-qnx.test/mcp' },
    });
    wsQnx = (r1.json() as { workspace: { id: string } }).workspace.id;

    const r2 = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      headers: WRITE,
      payload: { name: 'Legacy cluster', lainUrl: 'http://engine-old.test/mcp' },
    });
    wsOld = (r2.json() as { workspace: { id: string } }).workspace.id;

    engines.set(
      'http://engine-qnx.test/mcp',
      fixtureEngine(FIXTURE, (req) => seenCalls.push({ url: 'http://engine-qnx.test/mcp', req })),
    );
    engines.set('http://engine-old.test/mcp', unsupportedEngine());
  });

  afterEach(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('serves the full QNX map with paths, waitfor/image, unresolved calls and summary', async () => {
    const withStartup: RawFixture = {
      ...FIXTURE,
      hubs: FIXTURE.hubs.map((h, i) =>
        i === 0
          ? {
              ...h,
              waitfor: [
                {
                  binary: null,
                  buildfile: 'snippets/post_start',
                  line: 27,
                  site: 'img:waitfor:27',
                },
              ],
              image: [
                {
                  target: '/bin/sensor',
                  buildfile: 'snippets/post_start',
                  line: 10,
                  site: 'img:entry:10',
                },
              ],
            }
          : h,
      ),
    };
    engines.set('http://engine-qnx.test/mcp', fixtureEngine(withStartup));

    const res = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/map`,
      headers: READ,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      paths: Array<{ name: string; waitfor: unknown[]; image: unknown[] }>;
      unresolved: Array<{ reason: string; repo: string; path: string; line: number }>;
      unresolved_calls: number;
      complete: boolean;
      summary: string;
    };
    expect(body.paths.map((p) => p.name)).toEqual(['/dev/name/local/brake', '/dev/sensor']);
    expect(body.paths[0]?.waitfor).toHaveLength(1);
    expect(body.paths[0]?.image).toHaveLength(1);
    expect(body.unresolved).toHaveLength(5);
    expect(body.unresolved_calls).toBe(5);
    expect(body.complete).toBe(false);
    expect(body.summary).toContain('sensor_msg_t');
    expect(body.summary).toMatch(/Only C/i);
    expect(body.summary).not.toMatch(/\bsafe\b|nothing breaks/i);
  });

  it('filters /qnx/map by path_prefix, struct, and repo', async () => {
    const byPrefix = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/map?path_prefix=/dev/sensor`,
      headers: READ,
    });
    expect(byPrefix.statusCode).toBe(200);
    expect(
      (byPrefix.json() as { paths: Array<{ name: string }> }).paths.map((p) => p.name),
    ).toEqual(['/dev/sensor']);

    const byRepo = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/map?repo=brake-client`,
      headers: READ,
    });
    expect(byRepo.statusCode).toBe(200);
    expect((byRepo.json() as { paths: Array<{ name: string }> }).paths.map((p) => p.name)).toEqual([
      '/dev/sensor',
    ]);
    expect(seenCalls.some((c) => c.req.repo === 'brake-client')).toBe(true);

    const byUnknownStruct = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/map?struct=does_not_exist_t`,
      headers: READ,
    });
    expect(byUnknownStruct.statusCode).toBe(200);
    expect((byUnknownStruct.json() as { paths: unknown[] }).paths).toEqual([]);
  });

  it('computes impact for a struct across two paths, grouping shared, own-copy, and unknown clients', async () => {
    const withUnknownAndPrefix: RawFixture = {
      ...FIXTURE,
      hubs: FIXTURE.hubs.map((h) =>
        h.name === '/dev/sensor'
          ? {
              ...h,
              clients: [
                ...h.clients,
                {
                  association: 'unresolved',
                  binding: 'prefix',
                  confidence: 0.7,
                  id: 'mystery-client:Function:src/m.c:send:44',
                  line: 44,
                  opens: '/dev/sensor/sub',
                  path: 'src/m.c',
                  repo: 'mystery-client',
                  service: 'mystery-client',
                  site_kind: 'send',
                  struct: 'sensor_msg_t',
                },
              ],
            }
          : h,
      ),
    };
    engines.set('http://engine-qnx.test/mcp', fixtureEngine(withUnknownAndPrefix));

    const res = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/impact?struct=sensor_msg_t`,
      headers: READ,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      struct: string;
      defined_in: string;
      fields: string[];
      rebuild: Array<{ repo: string; file: string; line: number; id: string | null; path: string }>;
      edit_copy_then_rebuild: Array<{
        repo: string;
        file: string;
        line: number;
        id: string | null;
        path: string;
        headers_to_edit?: string[];
      }>;
      definition_unknown: Array<{
        repo: string;
        file: string;
        line: number;
        id: string | null;
        path: string;
        binding: string;
      }>;
      paths: Array<{ path: string; rebuild: unknown[]; edit_copy_then_rebuild: unknown[] }>;
      unresolved_calls: number;
      complete: boolean;
      summary: string;
    };

    expect(body.struct).toBe('sensor_msg_t');
    expect(body.defined_in).toBe('msg-contracts/include/sensor_msg.h');
    expect(body.fields).toEqual(['hdr.type uint16_t', 'hdr.subtype uint16_t', 'value uint32_t']);
    expect(body.rebuild).toEqual([
      expect.objectContaining({
        repo: 'brake-client',
        file: 'src/main.c',
        line: 18,
        id: 'brake-client:Function:src/main.c:topic-read%3Asrc/main.c%3A18:18',
        path: '/dev/sensor',
      }),
    ]);
    expect(body.edit_copy_then_rebuild).toEqual([
      expect.objectContaining({
        repo: 'telemetry-client',
        file: 'src/main.c',
        line: 16,
        id: 'telemetry-client:Function:src/main.c:topic-read%3Asrc/main.c%3A16:16',
        path: '/dev/name/local/brake',
        headers_to_edit: ['telemetry-client/include/telemetry_msg.h'],
      }),
    ]);
    expect(body.definition_unknown).toEqual([
      expect.objectContaining({
        repo: 'mystery-client',
        file: 'src/m.c',
        line: 44,
        id: 'mystery-client:Function:src/m.c:send:44',
        path: '/dev/sensor',
        binding: 'prefix',
      }),
    ]);
    expect(body.paths.map((p) => p.path)).toEqual(['/dev/name/local/brake', '/dev/sensor']);
    expect(body.unresolved_calls).toBe(5);
    expect(body.complete).toBe(false);
    expect(body.summary).toMatch(/prefix|inferred/i);
    expect(body.summary).not.toMatch(/\bsafe\b|nothing breaks/i);
  });

  it('sets complete=true only when unresolved_calls is 0', async () => {
    engines.set('http://engine-qnx.test/mcp', fixtureEngine({ ...FIXTURE, unresolved: [] }));
    const res = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/impact?struct=sensor_msg_t`,
      headers: READ,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { unresolved_calls: number; complete: boolean };
    expect(body.unresolved_calls).toBe(0);
    expect(body.complete).toBe(true);
  });

  it('filters /qnx/impact by exact path so sibling prefixes do not leak', async () => {
    const sensorHub = FIXTURE.hubs[1];
    if (!sensorHub) throw new Error('missing fixture hub');
    const withSibling: RawFixture = {
      ...FIXTURE,
      hubs: [
        ...FIXTURE.hubs,
        {
          ...sensorHub,
          name: '/dev/sensor_ext',
        },
      ],
    };
    engines.set('http://engine-qnx.test/mcp', fixtureEngine(withSibling));
    const res = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/impact?struct=sensor_msg_t&path=/dev/sensor`,
      headers: READ,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { paths: Array<{ path: string }>; rebuild: unknown[] };
    expect(body.paths.map((p) => p.path)).toEqual(['/dev/sensor']);
    expect(body.rebuild).toHaveLength(1);
  });

  it('returns an explicit 404 not-in-map error for an unknown struct', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/impact?struct=no_such_msg_t`,
      headers: READ,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({
      code: 'QnxStructNotFound',
      struct: 'no_such_msg_t',
      message: expect.stringMatching(/not in the.*map/i),
    });
  });

  it('returns 501 not-supported (not 500) for an engine without get_qnx_ipc_map, while the QNX workspace uses its own engine', async () => {
    const oldMap = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsOld}/qnx/map`,
      headers: READ,
    });
    expect(oldMap.statusCode).toBe(501);
    expect(oldMap.json()).toMatchObject({
      code: 'QnxNotSupported',
      message: expect.stringMatching(/not supported by this engine/i),
    });

    const oldImpact = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsOld}/qnx/impact?struct=sensor_msg_t`,
      headers: READ,
    });
    expect(oldImpact.statusCode).toBe(501);
    expect(oldImpact.json()).toMatchObject({
      code: 'QnxNotSupported',
      message: expect.stringMatching(/not supported by this engine/i),
    });

    // Meanwhile the QNX workspace is answered by its own engine.
    const qnxMap = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/map`,
      headers: READ,
    });
    expect(qnxMap.statusCode).toBe(200);
    expect((qnxMap.json() as { paths: unknown[] }).paths).toHaveLength(2);
  });

  // Lo que llega de verdad del adaptador: v0.16.3 contesta texto plano a una herramienta que no conoce.
  it.each([
    ['a timeout', 'lain call timed out at get_qnx_ipc_map', 502, 'LainUnavailable'],
    [
      'a rejection',
      'lain rejected get_qnx_ipc_map: Invalid argument: repo',
      502,
      'LainUnavailable',
    ],
    [
      'the plain-text answer of v0.16.3',
      'lain returned unparseable content[0].text for get_qnx_ipc_map',
      501,
      'QnxNotSupported',
    ],
  ])(
    'tells an engine without the tool from one that fails: %s',
    async (_, message, status, code) => {
      engines.set('http://engine-old.test/mcp', {
        ...createLainMock(),
        getQnxIpcMap: async () => {
          throw LainCallError.parse({ code: 'LainUnavailable', message });
        },
      });
      const res = await app.inject({
        method: 'GET',
        url: `/api/workspaces/${wsOld}/qnx/map`,
        headers: READ,
      });
      expect(res.statusCode).toBe(status);
      expect(res.json()).toMatchObject({ code });
    },
  );

  it('returns the exact same sites from the API, the MCP tool, and the assistant for the same struct', async () => {
    const apiRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsQnx}/qnx/impact?struct=sensor_msg_t`,
      headers: READ,
    });
    expect(apiRes.statusCode).toBe(200);
    const impact = apiRes.json() as {
      rebuild: Array<{ repo: string; file: string; line: number }>;
      edit_copy_then_rebuild: Array<{ repo: string; file: string; line: number }>;
      definition_unknown: Array<{ repo: string; file: string; line: number }>;
    };

    const qnxEngine = engines.get('http://engine-qnx.test/mcp');
    if (!qnxEngine) throw new Error('missing qnx engine');
    const dispatcher = createDispatcher({
      lain: qnxEngine,
      view: 'live',
      qnx: true,
    });
    const toolRes = await dispatcher.execute({
      id: 'c1',
      type: 'function',
      function: {
        name: 'qnx_message_map',
        arguments: JSON.stringify({ struct: 'sensor_msg_t' }),
      },
    });
    if (!toolRes.ok) throw new Error(toolRes.message);
    const summary = toolRes.data as {
      paths: Array<{
        messages: Array<{
          rebuild_fixes: Array<{ repo: string; path: string; lines: number[] }>;
          rebuild_does_not_fix: Array<{ repo: string; path: string; lines: number[] }>;
          definition_unknown: Array<{ repo: string; path: string; lines: number[] }>;
        }>;
      }>;
    };

    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });
    const mcpEntry = resolve(import.meta.dirname, '../../mcp/src/index.ts');
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', mcpEntry],
      env: {
        ...process.env,
        PARALLAX_API_URL: baseUrl,
        PARALLAX_TOKENS: JSON.stringify([{ token: 'read-tok', orgId: 'o', scopes: ['read'] }]),
      },
    });
    const mcpClient = new Client({ name: 'qnx-consistency-test', version: '0.0.0' });
    let mcpImpact: {
      rebuild: Array<{ repo: string; file: string; line: number }>;
      edit_copy_then_rebuild: Array<{ repo: string; file: string; line: number }>;
      definition_unknown: Array<{ repo: string; file: string; line: number }>;
    };
    try {
      await mcpClient.connect(transport);
      const wsList = await mcpClient.callTool({ name: 'parallax_list_workspaces', arguments: {} });
      expect(wsList.isError).toBeFalsy();
      expect(
        (wsList.structuredContent as { workspaces: Array<{ id: string }> }).workspaces.map(
          (w) => w.id,
        ),
      ).toContain(wsQnx);

      const mcpRes = await mcpClient.callTool({
        name: 'parallax_qnx_impact',
        arguments: { workspaceId: wsQnx, struct: 'sensor_msg_t' },
      });
      expect(mcpRes.isError).toBeFalsy();
      mcpImpact = mcpRes.structuredContent as typeof mcpImpact;
    } finally {
      await mcpClient.close();
    }

    const flatten = (groups: Array<{ repo: string; path: string; lines: number[] }>) =>
      groups.flatMap((g) => g.lines.map((line) => `${g.repo}/${g.path}:${line}`)).sort();
    const siteKeys = (sites: Array<{ repo: string; file: string; line: number }>) =>
      sites.map((s) => `${s.repo}/${s.file}:${s.line}`).sort();

    const apiRebuild = siteKeys(impact.rebuild);
    const apiOwnCopy = siteKeys(impact.edit_copy_then_rebuild);
    const apiUnknown = siteKeys(impact.definition_unknown);

    const assistantRebuild = flatten(
      summary.paths.flatMap((p) => p.messages.flatMap((m) => m.rebuild_fixes)),
    );
    const assistantOwnCopy = flatten(
      summary.paths.flatMap((p) => p.messages.flatMap((m) => m.rebuild_does_not_fix)),
    );
    const assistantUnknown = flatten(
      summary.paths.flatMap((p) => p.messages.flatMap((m) => m.definition_unknown)),
    );

    expect(apiRebuild).toEqual(assistantRebuild);
    expect(apiOwnCopy).toEqual(assistantOwnCopy);
    expect(apiUnknown).toEqual(assistantUnknown);
    expect(siteKeys(mcpImpact.rebuild)).toEqual(apiRebuild);
    expect(siteKeys(mcpImpact.edit_copy_then_rebuild)).toEqual(apiOwnCopy);
    expect(siteKeys(mcpImpact.definition_unknown)).toEqual(apiUnknown);
  });
});
