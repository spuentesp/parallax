import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { PARALLAX_VERSION } from '@parallax/shared';
import { TraceFlowInput } from '@parallax/shared/domain';
import { ListServiceRefsArgs } from '@parallax/shared/lain';
import { z } from 'zod';
import { type ApiClient, ApiClientError, ApiEndpointNotImplemented } from './api-client.js';

const ServiceRefsInput = ListServiceRefsArgs.extend({
  workspaceId: z.string().min(1),
  snapshot: z.literal('live').default('live'),
});

const SPEC_DOC =
  'https://github.com/spuentesp/parallax/blob/main/docs/superpowers/specs/2026-10-13-parallax-foundation-design.md';

export function buildMcpServer(api: ApiClient): McpServer {
  const server = new McpServer({ name: 'parallax', version: PARALLAX_VERSION });

  server.tool(
    'parallax_explore',
    'Explore an organization: list services, get a service with its consumers.',
    {
      orgId: z.string().min(1),
      focus: z.enum(['services', 'consumers', 'providers']).optional(),
      serviceId: z.string().optional(),
    },
    async (args) => {
      try {
        const data = await api.get(`/orgs/${args.orgId}`);
        return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
      } catch (e) {
        if (e instanceof ApiEndpointNotImplemented) {
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(e.body) }],
            isError: true,
          };
        }
        throw e;
      }
    },
  );

  server.tool(
    'parallax_assess_pr',
    'Trigger a PR impact assessment (lands in subproject 3).',
    {
      prUrl: z.string().url().optional(),
      orgId: z.string().min(1),
      repo: z.string().min(1).optional(),
      base: z.string().min(1).optional(),
      head: z.string().min(1).optional(),
    },
    async (args) => {
      const body = args.prUrl
        ? { prUrl: args.prUrl, orgId: args.orgId }
        : args.repo && args.base && args.head
          ? { repo: args.repo, base: args.base, head: args.head, orgId: args.orgId }
          : null;
      if (body === null) {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                error: 'repo, base and head are required when prUrl is absent',
              }),
            },
          ],
          isError: true,
        };
      }
      try {
        const data = await api.post('/assessments', body);
        return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
      } catch (e) {
        if (e instanceof ApiEndpointNotImplemented) {
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(e.body) }],
            isError: true,
          };
        }
        throw e;
      }
    },
  );

  server.tool(
    'parallax_get_assessment',
    'Read a persisted assessment (lands in subproject 3).',
    { assessmentId: z.string().min(1) },
    async (args) => {
      try {
        const data = await api.get(`/assessments/${args.assessmentId}`);
        return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
      } catch (e) {
        if (e instanceof ApiEndpointNotImplemented) {
          return {
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify({ ...e.body, specDoc: SPEC_DOC }),
              },
            ],
            isError: true,
          };
        }
        throw e;
      }
    },
  );

  server.tool(
    'parallax_get_evidence',
    'Read evidence (lands in subproject 3).',
    {
      assessmentId: z.string().min(1),
      evidenceId: z.string().min(1),
    },
    async () => {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              code: 'ApiEndpointNotImplemented',
              message: 'parallax_get_evidence lands in subproject 3',
              doc: SPEC_DOC,
            }),
          },
        ],
        isError: true,
      };
    },
  );

  server.tool(
    'parallax_step_call_stack',
    'Traverse the call stack on demand for a function or class. Returns definition file:line, outgoing calls (what it calls), and incoming callers (who calls it).',
    {
      workspaceId: z.string().min(1),
      repo: z.string().min(1),
      symbol: z.string().min(1),
    },
    async (args) => {
      try {
        const qs = new URLSearchParams({ repo: args.repo, symbol: args.symbol });
        const data = await api.get(
          `/api/workspaces/${args.workspaceId}/graph/symbol-context?${qs}`,
        );
        return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
      } catch (e) {
        if (e instanceof ApiEndpointNotImplemented) {
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(e.body) }],
            isError: true,
          };
        }
        throw e;
      }
    },
  );

  server.tool(
    'parallax_get_call_chain',
    'Find the call path between two symbols within a repo (from -> to).',
    {
      workspaceId: z.string().min(1),
      repo: z.string().min(1),
      from: z.string().min(1),
      to: z.string().min(1),
    },
    async (args) => {
      try {
        const qs = new URLSearchParams({ repo: args.repo, from: args.from, to: args.to });
        const data = await api.get(`/api/workspaces/${args.workspaceId}/graph/call-chain?${qs}`);
        return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
      } catch (e) {
        if (e instanceof ApiEndpointNotImplemented) {
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(e.body) }],
            isError: true,
          };
        }
        throw e;
      }
    },
  );

  server.tool(
    'parallax_list_service_refs',
    'List service URL and host references discovered by Lain, including resolution outcomes and optional route suggestions.',
    ServiceRefsInput.shape,
    async ({ workspaceId, ...query }) => {
      try {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(query)) {
          if (value !== undefined) params.set(key, String(value));
        }
        const data = await api.get(`/api/workspaces/${workspaceId}/service-refs?${params}`);
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(data) }],
          structuredContent: data as Record<string, unknown>,
        };
      } catch (e) {
        if (e instanceof ApiEndpointNotImplemented) {
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(e.body) }],
            isError: true,
          };
        }
        throw e;
      }
    },
  );

  server.tool(
    'parallax_trace_flow',
    'Trace an endpoint, symbol, or table across contract boundaries using Lain, with breadth or depth traversal.',
    TraceFlowInput.shape,
    async ({ workspaceId, ...body }) => {
      try {
        const data = await api.post(`/api/workspaces/${workspaceId}/trace/flow`, body);
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(data) }],
          structuredContent: data as Record<string, unknown>,
        };
      } catch (e) {
        if (e instanceof ApiEndpointNotImplemented) {
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(e.body) }],
            isError: true,
          };
        }
        throw e;
      }
    },
  );

  server.tool(
    'parallax_list_workspaces',
    'List available Parallax workspaces with their workspaceId, name, description, and repositories. Call this first when you need a workspaceId for another tool.',
    {},
    async () => {
      try {
        const data = await api.get<{
          workspaces: Array<{
            id: string;
            name: string;
            description?: string | null;
            repoCount?: number;
          }>;
        }>('/api/workspaces');
        const lines =
          data.workspaces.length === 0
            ? ['No workspaces configured.']
            : data.workspaces.map((w) => {
                const repos = w.repoCount !== undefined ? ` (${w.repoCount} repos)` : '';
                const desc = w.description ? ` — ${w.description}` : '';
                return `${w.id}: ${w.name}${repos}${desc}`;
              });
        return {
          content: [{ type: 'text' as const, text: lines.join('\n') }],
          structuredContent: data as Record<string, unknown>,
        };
      } catch (e) {
        return formatApiError(e);
      }
    },
  );

  server.tool(
    'parallax_qnx_map',
    'Inspect the QNX message-passing map for a workspace (servers, clients, message structs in declaration order, startup waitfor/image entries, and unresolved calls). Use to answer "Who talks to /dev/gpio?" or list all QNX paths.',
    {
      workspaceId: z.string().min(1),
      path_prefix: z.string().min(1).optional(),
      struct: z.string().min(1).optional(),
      repo: z.string().min(1).optional(),
    },
    async ({ workspaceId, path_prefix, struct, repo }) => {
      try {
        const params = new URLSearchParams();
        if (path_prefix !== undefined) params.set('path_prefix', path_prefix);
        if (struct !== undefined) params.set('struct', struct);
        if (repo !== undefined) params.set('repo', repo);
        const qs = params.toString();
        const data = await api.get<{ summary: string } & Record<string, unknown>>(
          `/api/workspaces/${encodeURIComponent(workspaceId)}/qnx/map${qs ? `?${qs}` : ''}`,
        );
        return {
          content: [{ type: 'text' as const, text: data.summary }],
          structuredContent: data,
        };
      } catch (e) {
        return formatApiError(e);
      }
    },
  );

  server.tool(
    'parallax_qnx_impact',
    'Call this BEFORE editing any C struct sent with MsgSend. Reports every QNX client send site depending on the struct, separating clients that share the header (need a rebuild) from clients with their own copy (must edit their copy before rebuilding), plus unresolved calls.',
    {
      workspaceId: z.string().min(1),
      struct: z.string().min(1),
      path: z.string().min(1).optional(),
    },
    async ({ workspaceId, struct, path }) => {
      try {
        const params = new URLSearchParams({ struct });
        if (path !== undefined) params.set('path', path);
        const data = await api.get<{ summary: string } & Record<string, unknown>>(
          `/api/workspaces/${encodeURIComponent(workspaceId)}/qnx/impact?${params}`,
        );
        return {
          content: [{ type: 'text' as const, text: data.summary }],
          structuredContent: data,
        };
      } catch (e) {
        return formatApiError(e);
      }
    },
  );

  server.tool(
    'parallax_qnx_export',
    'Export a versionable QNX contract snapshot (format="json", with canonical struct layout hashes and copied-header list for Git tracking/diffing) or a Mermaid system flowchart (format="mermaid") for a workspace.',
    {
      workspaceId: z.string().min(1),
      format: z.enum(['json', 'mermaid']).default('json'),
    },
    async ({ workspaceId, format }) => {
      try {
        const qs = new URLSearchParams({ format });
        const data = await api.get<Record<string, unknown>>(
          `/api/workspaces/${encodeURIComponent(workspaceId)}/qnx/export?${qs}`,
        );
        const text =
          format === 'mermaid' && typeof data.mermaid === 'string'
            ? data.mermaid
            : JSON.stringify(data, null, 2);
        return {
          content: [{ type: 'text' as const, text }],
          structuredContent: data,
        };
      } catch (e) {
        return formatApiError(e);
      }
    },
  );

  return server;
}

function formatApiError(e: unknown): {
  content: Array<{ type: 'text'; text: string }>;
  isError: true;
} {
  if (e instanceof ApiEndpointNotImplemented) {
    const msg = typeof e.body.message === 'string' ? e.body.message : JSON.stringify(e.body);
    return { content: [{ type: 'text' as const, text: msg }], isError: true };
  }
  if (e instanceof ApiClientError) {
    const body = e.body as Record<string, unknown> | null;
    const msg =
      body && typeof body.message === 'string' ? body.message : JSON.stringify(body ?? e.message);
    return { content: [{ type: 'text' as const, text: msg }], isError: true };
  }
  throw e;
}

export async function runStdio(api: ApiClient): Promise<void> {
  const server = buildMcpServer(api);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
