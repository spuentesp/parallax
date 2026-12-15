import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../src/api-client.js';
import { buildMcpServer } from '../src/server.js';

const SPEC_DOC =
  'https://github.com/spuentesp/parallax/blob/main/docs/superpowers/specs/2026-10-13-parallax-foundation-design.md';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => {
  vi.restoreAllMocks();
});

async function connect(): Promise<Client> {
  const api = new ApiClient({ baseUrl: 'http://api', token: 't' });
  const server = buildMcpServer(api);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'mcp-tests', version: '0.0.0' });
  await client.connect(clientTransport);
  return client;
}

function textOf(res: { content: Array<{ type: string; text?: string }> }): string {
  const block = res.content[0];
  if (!block || block.type !== 'text' || block.text === undefined) {
    throw new Error(`expected a text block, got ${JSON.stringify(res.content)}`);
  }
  return block.text;
}

describe('buildMcpServer', () => {
  it('announces the parallax server identity', async () => {
    const client = await connect();
    expect(client.getServerVersion()).toEqual({ name: 'parallax', version: '0.2.0' });
  });

  it('parallax_explore serves the organization payload as JSON text', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse(200, { orgs: [] }));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_explore',
      arguments: { orgId: 'acme' },
    });
    expect(textOf(res as { content: Array<{ type: string; text?: string }> })).toBe('{"orgs":[]}');
    expect(res.isError).toBeFalsy();
  });

  it('parallax_explore reports unimplemented endpoints as an error result', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse(501, { code: 'NotImplemented', message: 'x' }),
    );
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_explore',
      arguments: { orgId: 'acme' },
    });
    expect(res.isError).toBe(true);
    expect(JSON.parse(textOf(res as { content: Array<{ type: string; text?: string }> }))).toEqual({
      code: 'NotImplemented',
      message: 'x',
    });
  });

  it('parallax_explore surfaces real api failures as an error result, never as success', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse(500, { boom: true }));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_explore',
      arguments: { orgId: 'acme' },
    });
    expect(res.isError).toBe(true);
    expect(textOf(res as { content: Array<{ type: string; text?: string }> })).toBe(
      'api 500: {"boom":true}',
    );
  });

  it('parallax_assess_pr posts the prUrl form when a prUrl is given', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, { created: true }));
    const client = await connect();
    await client.callTool({
      name: 'parallax_assess_pr',
      arguments: { orgId: 'acme', prUrl: 'https://github.com/o/r/pull/1' },
    });
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      prUrl: 'https://github.com/o/r/pull/1',
      orgId: 'acme',
    });
  });

  it('parallax_assess_pr posts the repo/base/head form when no prUrl is given', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, { created: true }));
    const client = await connect();
    await client.callTool({
      name: 'parallax_assess_pr',
      arguments: { orgId: 'acme', repo: 'orders', base: 'a', head: 'b' },
    });
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      repo: 'orders',
      base: 'a',
      head: 'b',
      orgId: 'acme',
    });
  });

  it('parallax_assess_pr rejects an input with neither prUrl nor repo/base/head', async () => {
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_assess_pr',
      arguments: { orgId: 'acme' },
    });
    expect(res.isError).toBe(true);
    expect(JSON.parse(textOf(res as { content: Array<{ type: string; text?: string }> }))).toEqual({
      error: 'repo, base and head are required when prUrl is absent',
    });
  });

  it('parallax_assess_pr reports unimplemented endpoints as an error result', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse(501, { code: 'NotImplemented' }),
    );
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_assess_pr',
      arguments: { orgId: 'acme', prUrl: 'https://github.com/o/r/pull/1' },
    });
    expect(res.isError).toBe(true);
    expect(JSON.parse(textOf(res as { content: Array<{ type: string; text?: string }> }))).toEqual({
      code: 'NotImplemented',
    });
  });

  it('parallax_get_assessment reads the persisted report', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, { assessment: { id: 'a_1' } }));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_get_assessment',
      arguments: { assessmentId: 'a_1' },
    });
    expect(fetchSpy).toHaveBeenCalledWith('http://api/assessments/a_1', expect.anything());
    expect(textOf(res as { content: Array<{ type: string; text?: string }> })).toBe(
      '{"assessment":{"id":"a_1"}}',
    );
  });

  it('parallax_get_assessment points at the spec doc when the endpoint is missing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse(501, { code: 'NotImplemented', message: 'x' }),
    );
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_get_assessment',
      arguments: { assessmentId: 'a_1' },
    });
    expect(res.isError).toBe(true);
    expect(JSON.parse(textOf(res as { content: Array<{ type: string; text?: string }> }))).toEqual({
      code: 'NotImplemented',
      message: 'x',
      specDoc: SPEC_DOC,
    });
  });

  it('parallax_get_evidence answers not-implemented without touching the api', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_get_evidence',
      arguments: { assessmentId: 'a_1', evidenceId: 'e_1' },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.isError).toBe(true);
    expect(JSON.parse(textOf(res as { content: Array<{ type: string; text?: string }> }))).toEqual({
      code: 'ApiEndpointNotImplemented',
      message: 'parallax_get_evidence lands in subproject 3',
      doc: SPEC_DOC,
    });
  });
});

describe('buildMcpServer (tool contract)', () => {
  it('registers twelve tools with the documented descriptions and input schemas', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((t) => [t.name, t]));
    expect([...byName.keys()].sort()).toEqual([
      'parallax_assess_pr',
      'parallax_explore',
      'parallax_get_assessment',
      'parallax_get_call_chain',
      'parallax_get_evidence',
      'parallax_list_service_refs',
      'parallax_list_workspaces',
      'parallax_qnx_export',
      'parallax_qnx_impact',
      'parallax_qnx_map',
      'parallax_step_call_stack',
      'parallax_trace_flow',
    ]);
    expect(byName.get('parallax_explore')?.description).toBe(
      'Explore an organization: list services, get a service with its consumers.',
    );
    expect(byName.get('parallax_assess_pr')?.description).toBe(
      'Trigger a PR impact assessment (lands in subproject 3).',
    );
    expect(byName.get('parallax_get_assessment')?.description).toBe(
      'Read a persisted assessment (lands in subproject 3).',
    );
    expect(byName.get('parallax_get_evidence')?.description).toBe(
      'Read evidence (lands in subproject 3).',
    );
    expect(byName.get('parallax_step_call_stack')?.description).toBe(
      'Traverse the call stack on demand for a function or class. Returns definition file:line, outgoing calls (what it calls), and incoming callers (who calls it).',
    );
    expect(byName.get('parallax_get_call_chain')?.description).toBe(
      'Find the call path between two symbols within a repo (from -> to).',
    );

    const step = byName.get('parallax_step_call_stack')?.inputSchema as {
      properties: Record<string, Record<string, unknown>>;
      required: string[];
    };
    expect(step.required).toEqual(['workspaceId', 'repo', 'symbol']);
    expect(step.properties.workspaceId).toMatchObject({ minLength: 1 });
    expect(step.properties.repo).toMatchObject({ minLength: 1 });
    expect(step.properties.symbol).toMatchObject({ minLength: 1 });

    const chain = byName.get('parallax_get_call_chain')?.inputSchema as {
      properties: Record<string, Record<string, unknown>>;
      required: string[];
    };
    expect(chain.required).toEqual(['workspaceId', 'repo', 'from', 'to']);
    expect(chain.properties.workspaceId).toMatchObject({ minLength: 1 });
    expect(chain.properties.repo).toMatchObject({ minLength: 1 });
    expect(chain.properties.from).toMatchObject({ minLength: 1 });
    expect(chain.properties.to).toMatchObject({ minLength: 1 });

    const explore = byName.get('parallax_explore')?.inputSchema as {
      properties: Record<string, Record<string, unknown>>;
      required: string[];
    };
    expect(explore.required).toEqual(['orgId']);
    expect(explore.properties.orgId).toMatchObject({ minLength: 1 });
    expect(explore.properties.focus?.enum).toEqual(['services', 'consumers', 'providers']);
    expect(explore.properties.serviceId).toMatchObject({ type: 'string' });

    const assess = byName.get('parallax_assess_pr')?.inputSchema as {
      properties: Record<string, Record<string, unknown>>;
      required: string[];
    };
    expect(assess.required).toEqual(['orgId']);
    expect(assess.properties.prUrl).toMatchObject({ type: 'string', format: 'uri' });
    expect(assess.properties.base).toMatchObject({ minLength: 1 });
    expect(assess.properties.head).toMatchObject({ minLength: 1 });

    const evidence = byName.get('parallax_get_evidence')?.inputSchema as {
      properties: Record<string, Record<string, unknown>>;
      required: string[];
    };
    expect(evidence.required).toEqual(['assessmentId', 'evidenceId']);
    expect(evidence.properties.assessmentId).toMatchObject({ minLength: 1 });
    expect(evidence.properties.evidenceId).toMatchObject({ minLength: 1 });

    expect(byName.get('parallax_qnx_impact')?.description).toMatch(/before.*editing.*MsgSend/is);
    const qnxImpact = byName.get('parallax_qnx_impact')?.inputSchema as {
      properties: Record<string, Record<string, unknown>>;
      required: string[];
    };
    expect(qnxImpact.required).toEqual(['workspaceId', 'struct']);
    expect(qnxImpact.properties.workspaceId).toMatchObject({ minLength: 1 });
    expect(qnxImpact.properties.struct).toMatchObject({ minLength: 1 });

    const qnxMap = byName.get('parallax_qnx_map')?.inputSchema as {
      properties: Record<string, Record<string, unknown>>;
      required: string[];
    };
    expect(qnxMap.required).toEqual(['workspaceId']);
  });

  it('parallax_explore requests the orgs path for the given org', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse(200, {}));
    const client = await connect();
    await client.callTool({ name: 'parallax_explore', arguments: { orgId: 'acme' } });
    expect(fetchSpy).toHaveBeenCalledWith('http://api/orgs/acme', expect.anything());
  });

  it('parallax_assess_pr posts to /assessments and answers with the payload as JSON text', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, { created: true }));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_assess_pr',
      arguments: { orgId: 'acme', prUrl: 'https://github.com/o/r/pull/1' },
    });
    expect(fetchSpy).toHaveBeenCalledWith('http://api/assessments', expect.anything());
    const typed = res as { content: Array<{ type: string; text?: string }> };
    expect(typed.content).toHaveLength(1);
    expect(textOf(typed)).toBe('{"created":true}');
    expect(res.isError).toBeFalsy();
  });

  it('parallax_assess_pr surfaces real api failures as an error result', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse(500, { boom: true }));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_assess_pr',
      arguments: { orgId: 'acme', prUrl: 'https://github.com/o/r/pull/1' },
    });
    expect(res.isError).toBe(true);
    expect(textOf(res as { content: Array<{ type: string; text?: string }> })).toBe(
      'api 500: {"boom":true}',
    );
  });

  it('parallax_assess_pr rejects partial repo/base/head inputs', async () => {
    const client = await connect();
    for (const args of [
      { orgId: 'acme' },
      { orgId: 'acme', repo: 'orders' },
      { orgId: 'acme', repo: 'orders', base: 'a' },
      { orgId: 'acme', head: 'b' },
      { orgId: 'acme', repo: 'orders', head: 'b' },
      { orgId: 'acme', base: 'a', head: 'b' },
    ]) {
      const res = await client.callTool({ name: 'parallax_assess_pr', arguments: args });
      expect(res.isError).toBe(true);
      expect(
        JSON.parse(textOf(res as { content: Array<{ type: string; text?: string }> })),
      ).toEqual({
        error: 'repo, base and head are required when prUrl is absent',
      });
    }
  });

  it('parallax_get_assessment surfaces real api failures as an error result', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(jsonResponse(500, { boom: true }));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_get_assessment',
      arguments: { assessmentId: 'a_1' },
    });
    expect(res.isError).toBe(true);
    expect(textOf(res as { content: Array<{ type: string; text?: string }> })).toBe(
      'api 500: {"boom":true}',
    );
  });

  it('parallax_step_call_stack queries symbol-context endpoint', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, { symbol: 'foo', callers: [], callees: [] }));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_step_call_stack',
      arguments: { workspaceId: 'ws_1', repo: 'backend', symbol: 'foo' },
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://api/api/workspaces/ws_1/graph/symbol-context?repo=backend&symbol=foo',
      expect.anything(),
    );
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(textOf(res as { content: Array<{ type: string; text?: string }> }))).toEqual({
      symbol: 'foo',
      callers: [],
      callees: [],
    });
  });

  it('parallax_get_call_chain queries call-chain endpoint', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, { found: true, chain: ['a', 'b'] }));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_get_call_chain',
      arguments: { workspaceId: 'ws_1', repo: 'backend', from: 'a', to: 'b' },
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://api/api/workspaces/ws_1/graph/call-chain?repo=backend&from=a&to=b',
      expect.anything(),
    );
    expect(res.isError).toBeFalsy();
    expect(JSON.parse(textOf(res as { content: Array<{ type: string; text?: string }> }))).toEqual({
      found: true,
      chain: ['a', 'b'],
    });
  });

  it('parallax_list_service_refs forwards filters and returns structured data', async () => {
    const payload = { items: [{ service: 'orders', outcome: { kind: 'resolved' } }], scope: {} };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, payload));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_list_service_refs',
      arguments: {
        workspaceId: 'ws_1',
        outcome: 'resolved',
        suggestions: true,
        min_score: 0.7,
        limit: 10,
      },
    });
    const [url] = fetchSpy.mock.calls[0] as [string];
    expect(url).toBe(
      'http://api/api/workspaces/ws_1/service-refs?snapshot=live&outcome=resolved&limit=10&suggestions=true&min_score=0.7',
    );
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual(payload);
  });

  it('parallax_trace_flow posts the native flow request and returns structured data', async () => {
    const payload = { paths: [], gaps: [], strategy: 'depth', truncated: false };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, payload));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_trace_flow',
      arguments: {
        workspaceId: 'ws_1',
        from: { endpoint: { key: 'graphql:query:products', service: 'api' } },
        direction: 'downstream',
        strategy: 'depth',
        depth: 8,
        cap: 2,
      },
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://api/api/workspaces/ws_1/trace/flow',
      expect.anything(),
    );
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      from: { endpoint: { key: 'graphql:query:products', service: 'api' } },
      direction: 'downstream',
      strategy: 'depth',
      depth: 8,
      cap: 2,
      snapshot: 'live',
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual(payload);
    expect(JSON.parse(textOf(res as { content: Array<{ type: string; text?: string }> }))).toEqual(
      payload,
    );
  });

  it('parallax_list_workspaces returns workspace summaries as text and structured data', async () => {
    const payload = {
      workspaces: [
        {
          id: 'ws_cluster_c',
          name: 'Cluster C: QNX Raspberry Pi Message Passing',
          description: 'QNX 8.0 repos',
          repoCount: 7,
          repos: [],
        },
      ],
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, payload));
    const client = await connect();
    const res = await client.callTool({ name: 'parallax_list_workspaces', arguments: {} });
    expect(fetchSpy).toHaveBeenCalledWith('http://api/api/workspaces', expect.anything());
    expect(res.isError).toBeFalsy();
    expect(textOf(res as { content: Array<{ type: string; text?: string }> })).toContain(
      'ws_cluster_c',
    );
    expect(res.structuredContent).toEqual(payload);
  });

  it('parallax_qnx_map forwards filters and returns describeQnxMap text plus structured data', async () => {
    const payload = {
      paths: [
        {
          name: '/dev/gpio',
          service: 'rpi-gpio',
          servers: [],
          clients: [],
          payload: [],
          waitfor: [],
          image: [],
        },
      ],
      unresolved: [],
      unresolved_calls: 15,
      complete: false,
      summary: '/dev/gpio: server rpi-gpio/resmgr/main.c:699 (service rpi-gpio).',
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, payload));
    const client = await connect();
    const res = await client.callTool({
      name: 'parallax_qnx_map',
      arguments: { workspaceId: 'ws_cluster_c', path_prefix: '/dev/gpio', repo: 'rpi-gpio' },
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://api/api/workspaces/ws_cluster_c/qnx/map?path_prefix=%2Fdev%2Fgpio&repo=rpi-gpio',
      expect.anything(),
    );
    expect(res.isError).toBeFalsy();
    expect(textOf(res as { content: Array<{ type: string; text?: string }> })).toBe(
      payload.summary,
    );
    expect(res.structuredContent).toEqual(payload);
  });

  it('parallax_qnx_impact returns summary text plus structured sites, and surfaces 404/501 clearly', async () => {
    const payload = {
      struct: 'sensor_msg_t',
      defined_in: 'msg-contracts/include/sensor_msg.h',
      fields: ['hdr.type uint16_t', 'hdr.subtype uint16_t', 'value uint32_t'],
      rebuild: [
        {
          repo: 'brake-client',
          file: 'src/main.c',
          line: 18,
          id: 'ev1',
          path: '/dev/sensor',
          binding: 'exact',
          confidence: 1,
        },
      ],
      edit_copy_then_rebuild: [
        {
          repo: 'telemetry-client',
          file: 'src/main.c',
          line: 16,
          id: 'ev2',
          path: '/dev/name/local/brake',
          binding: 'exact',
          confidence: 1,
          headers_to_edit: ['telemetry-client/include/telemetry_msg.h'],
        },
      ],
      definition_unknown: [],
      paths: [],
      unresolved_calls: 5,
      complete: false,
      summary: 'A rebuild fixes 1 send site: brake-client/src/main.c:18.',
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, payload))
      .mockResolvedValueOnce(
        jsonResponse(404, {
          code: 'QnxStructNotFound',
          message: 'Struct "foo_t" is not in the QNX message map.',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(501, {
          code: 'QnxNotSupported',
          message: 'QNX message map is not supported by this engine',
        }),
      );
    const client = await connect();

    const ok = await client.callTool({
      name: 'parallax_qnx_impact',
      arguments: { workspaceId: 'ws_cluster_c', struct: 'sensor_msg_t', path: '/dev/sensor' },
    });
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      'http://api/api/workspaces/ws_cluster_c/qnx/impact?struct=sensor_msg_t&path=%2Fdev%2Fsensor',
      expect.anything(),
    );
    expect(ok.isError).toBeFalsy();
    expect(textOf(ok as { content: Array<{ type: string; text?: string }> })).toBe(payload.summary);
    expect(ok.structuredContent).toEqual(payload);

    const notFound = await client.callTool({
      name: 'parallax_qnx_impact',
      arguments: { workspaceId: 'ws_cluster_c', struct: 'foo_t' },
    });
    expect(notFound.isError).toBe(true);
    expect(textOf(notFound as { content: Array<{ type: string; text?: string }> })).toMatch(
      /not in the QNX message map/i,
    );

    const unsupported = await client.callTool({
      name: 'parallax_qnx_impact',
      arguments: { workspaceId: 'ws_cluster_a', struct: 'sensor_msg_t' },
    });
    expect(unsupported.isError).toBe(true);
    expect(textOf(unsupported as { content: Array<{ type: string; text?: string }> })).toMatch(
      /not supported by this engine/i,
    );
  });

  it('parallax_qnx_export exports JSON snapshots and Mermaid diagrams', async () => {
    const jsonSnap = {
      schema_version: 1,
      workspace: { id: 'ws_cluster_c', name: 'Cluster C' },
      paths: [],
      copied_headers: [],
      unresolved: [],
      unresolved_calls: 0,
      complete: true,
      caveats: [],
    };
    const mermaidOut = {
      format: 'mermaid',
      mermaid: 'flowchart LR\n  a --> b',
      unresolved_calls: 15,
      complete: false,
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse(200, jsonSnap))
      .mockResolvedValueOnce(jsonResponse(200, mermaidOut));
    const client = await connect();

    const j = await client.callTool({
      name: 'parallax_qnx_export',
      arguments: { workspaceId: 'ws_cluster_c', format: 'json' },
    });
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      'http://api/api/workspaces/ws_cluster_c/qnx/export?format=json',
      expect.anything(),
    );
    expect(j.isError).toBeFalsy();
    expect(j.structuredContent).toEqual(jsonSnap);
    expect(JSON.parse(textOf(j as { content: Array<{ type: string; text?: string }> }))).toEqual(
      jsonSnap,
    );

    const m = await client.callTool({
      name: 'parallax_qnx_export',
      arguments: { workspaceId: 'ws_cluster_c', format: 'mermaid' },
    });
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      'http://api/api/workspaces/ws_cluster_c/qnx/export?format=mermaid',
      expect.anything(),
    );
    expect(m.isError).toBeFalsy();
    expect(textOf(m as { content: Array<{ type: string; text?: string }> })).toBe(
      mermaidOut.mermaid,
    );
    expect(m.structuredContent).toEqual(mermaidOut);
  });
});
