// Single source of truth for QNX IPC map grouping, impact analysis, and plain-text summaries.
// Consumed by the REST API (/qnx/map, /qnx/impact), MCP tools (via API), web page, and assistant.

import {
  type QnxHub,
  QnxHubSchema,
  type QnxImpactPathGroup,
  type QnxImpactResponse,
  type QnxImpactSite,
  type QnxMapResponse,
  type QnxUnresolved,
  QnxUnresolvedSchema,
} from '@parallax/shared/domain';

type HubClient = QnxHub['clients'][number];

export interface RawQnxIpcMap {
  hubs?: unknown[];
  unresolved?: unknown[];
}

export interface SiteGroup {
  repo: string;
  path: string;
  lines: number[];
  /** First site's evidence id: citable for the group. */
  id: string | null;
  /** True if any site in the group was bound by directory prefix (inferred, confidence 0.7). */
  inferred_prefix?: boolean;
}

export interface QnxMapSummary {
  note: string;
  paths: Array<{
    path: string;
    service: string;
    servers: string[];
    waitfor: Array<{ buildfile: string; line: number; binary: string | null }>;
    image: Array<{ buildfile: string; line: number; target: string }>;
    messages: Array<{
      struct: string;
      header: string;
      fields: string[];
      own_copies: string[];
      rebuild_fixes: SiteGroup[];
      rebuild_does_not_fix: SiteGroup[];
      definition_unknown: SiteGroup[];
    }>;
    /** Sites without a struct: opens, waitfor, and untyped sends. */
    other_sites: Array<SiteGroup & { kind: string }>;
  }>;
  unresolved_calls: number;
}

const NOTE =
  'rebuild_fixes: clients that include the same header as the server (they still need to be rebuilt). rebuild_does_not_fix: clients with their own copy of the struct; a rebuild alone does not fix them — that copy must be edited first. The map does not say whether the server checks the message size. unresolved_calls may hide more clients (see list_unresolved). Only C sources are read, not C++.';

/** Parse raw hubs and unresolved entries from Lain's get_qnx_ipc_map payload. */
export function parseRawQnxMap(raw: RawQnxIpcMap): {
  hubs: QnxHub[];
  unresolved: QnxUnresolved[];
  unresolvedCount: number;
} {
  const hubs: QnxHub[] = [];
  for (const candidate of raw.hubs ?? []) {
    const parsed = QnxHubSchema.safeParse(candidate);
    if (parsed.success) hubs.push(parsed.data);
  }
  const unresolved: QnxUnresolved[] = [];
  for (const candidate of raw.unresolved ?? []) {
    const parsed = QnxUnresolvedSchema.safeParse(candidate);
    if (parsed.success) unresolved.push(parsed.data);
  }
  const unresolvedCount = Math.max(unresolved.length, raw.unresolved?.length ?? 0);
  return { hubs, unresolved, unresolvedCount };
}

interface ClassifiedClients {
  rebuild: HubClient[];
  edit_copy_then_rebuild: HubClient[];
  definition_unknown: HubClient[];
}

/**
 * Single grouping implementation shared by the assistant, API, MCP tools, and web UI:
 * classifies every client send site carrying `structName` on `hub` into:
 *   - rebuild (shared header)
 *   - edit_copy_then_rebuild (own copy)
 *   - definition_unknown (unresolved or missing association)
 */
export function classifyStructClients(hub: QnxHub, structName: string): ClassifiedClients {
  const rebuild: HubClient[] = [];
  const edit_copy_then_rebuild: HubClient[] = [];
  const definition_unknown: HubClient[] = [];
  for (const c of hub.clients) {
    if (c.struct !== structName) continue;
    if (c.association === 'shared') {
      rebuild.push(c);
    } else if (c.association === 'local_copy') {
      edit_copy_then_rebuild.push(c);
    } else {
      definition_unknown.push(c);
    }
  }
  const byLocation = (a: HubClient, b: HubClient) =>
    a.repo.localeCompare(b.repo) || a.path.localeCompare(b.path) || a.line - b.line;
  rebuild.sort(byLocation);
  edit_copy_then_rebuild.sort(byLocation);
  definition_unknown.sort(byLocation);
  return { rebuild, edit_copy_then_rebuild, definition_unknown };
}

function groupByFile(clients: readonly HubClient[]): SiteGroup[] {
  const byFile = new Map<string, SiteGroup>();
  for (const c of clients) {
    const key = `${c.repo}/${c.path}`;
    const existing = byFile.get(key) ?? {
      repo: c.repo,
      path: c.path,
      lines: [],
      id: c.id ?? null,
    };
    existing.lines.push(c.line);
    if (c.binding === 'prefix') existing.inferred_prefix = true;
    byFile.set(key, existing);
  }
  for (const g of byFile.values()) g.lines.sort((a, b) => a - b);
  return [...byFile.values()];
}

function toImpactSite(
  hubPath: string,
  c: HubClient,
  headersToEdit?: readonly string[],
): QnxImpactSite {
  return {
    repo: c.repo,
    file: c.path,
    line: c.line,
    id: c.id ?? null,
    path: hubPath,
    binding: c.binding,
    confidence: Math.round(c.confidence * 100) / 100,
    ...(c.opens ? { opens: c.opens } : {}),
    ...(headersToEdit && headersToEdit.length > 0 ? { headers_to_edit: [...headersToEdit] } : {}),
  };
}

export function summarizeQnxMap(raw: RawQnxIpcMap, struct?: string): QnxMapSummary {
  const { hubs, unresolvedCount } = parseRawQnxMap(raw);
  const paths: QnxMapSummary['paths'] = [];
  for (const hub of hubs) {
    const payload = hub.payload.filter((p) => struct === undefined || p.schema === struct);
    if (struct !== undefined && payload.length === 0) continue;
    const untyped = hub.clients.filter((c) => c.struct === null);
    paths.push({
      path: hub.name,
      service: hub.service,
      servers: hub.servers.map((s) => `${s.repo}/${s.path}:${s.line}`),
      waitfor: hub.waitfor.map((w) => ({
        buildfile: w.buildfile,
        line: w.line,
        binary: w.binary,
      })),
      image: hub.image.map((img) => ({
        buildfile: img.buildfile,
        line: img.line,
        target: img.target,
      })),
      messages: payload.map((p) => {
        const classified = classifyStructClients(hub, p.schema);
        return {
          struct: p.schema,
          header: p.defined_in,
          fields: p.fields.map((f) => `${f.path} ${f.type}`),
          own_copies: p.copies,
          rebuild_fixes: groupByFile(classified.rebuild),
          rebuild_does_not_fix: groupByFile(classified.edit_copy_then_rebuild),
          definition_unknown: groupByFile(classified.definition_unknown),
        };
      }),
      other_sites: [...new Set(untyped.map((c) => c.site_kind))].flatMap((kind) =>
        groupByFile(untyped.filter((c) => c.site_kind === kind)).map((g) => ({ kind, ...g })),
      ),
    });
  }
  return {
    note:
      paths.length === 0
        ? 'No path in the map matches. Sends the engine could not type are in list_unresolved.'
        : NOTE,
    paths,
    unresolved_calls: unresolvedCount,
  };
}

/** Arguments for get_qnx_ipc_map read from a natural-language question: a struct and a path. */
export function qnxArgsIn(question: string): { struct?: string; path_prefix?: string } {
  const struct =
    /\b[A-Za-z]\w*_t\b/.exec(question)?.[0] ?? /\bstruct ([A-Za-z]\w*_\w+)/.exec(question)?.[1];
  const path = /\/dev\/[\w/-]*\w/.exec(question)?.[0];
  return { ...(struct ? { struct } : {}), ...(path ? { path_prefix: path } : {}) };
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
const places = (groups: readonly SiteGroup[]): string =>
  groups
    .map((g) => {
      const prefixNote = g.inferred_prefix ? ' (inferred by prefix, confidence 0.7)' : '';
      return `${g.repo}/${g.path}:${g.lines.join(',')}${prefixNote}${g.id ? ` [ev:${g.id}]` : ''}`;
    })
    .join('; ');
const sends = (groups: readonly SiteGroup[]): string =>
  count(
    groups.reduce((n, g) => n + g.lines.length, 0),
    'send site',
  );

/** Plain-language summary of a QNX map, shared by the assistant, API, and MCP tools. */
export function describeQnxMap(map: QnxMapSummary): string {
  const lines: string[] = [];
  for (const p of map.paths) {
    lines.push(`${p.path}: server ${p.servers.join(', ') || 'unknown'} (service ${p.service}).`);
    for (const m of p.messages) {
      lines.push(`- ${m.struct} on ${p.path}, defined in ${m.header}: ${m.fields.join(', ')}.`);
      if (m.rebuild_fixes.length) {
        lines.push(
          `  - A rebuild fixes ${sends(m.rebuild_fixes)}: ${places(m.rebuild_fixes)}. They share the server's header (shared header does not mean they are already rebuilt).`,
        );
      }
      if (m.rebuild_does_not_fix.length) {
        lines.push(
          `  - A rebuild alone does NOT fix ${sends(m.rebuild_does_not_fix)}: ${places(m.rebuild_does_not_fix)}. They use their own copy of the struct, which must be edited first: ${m.own_copies.join(', ')}.`,
        );
      }
      if (m.definition_unknown.length) {
        lines.push(
          `  - Definition unknown for ${sends(m.definition_unknown)}: ${places(m.definition_unknown)}.`,
        );
      }
    }
    if (p.waitfor.length > 0) {
      const waits = p.waitfor
        .map((w) => `${w.buildfile}:${w.line}${w.binary ? ` (${w.binary})` : ''}`)
        .join('; ');
      lines.push(`- Startup waitfor: ${waits}.`);
    }
    if (p.image.length > 0) {
      const entries = p.image.map((e) => `${e.target} (${e.buildfile}:${e.line})`).join('; ');
      lines.push(`- Image entries: ${entries}.`);
    }
    const labels = {
      send: 'Sends a message whose struct is unknown',
      connect: 'Only opens the path, which alone sends nothing',
      waitfor: 'A startup script only waits for the path and sends nothing',
    };
    for (const [kind, label] of Object.entries(labels)) {
      const sites = p.other_sites.filter((s) => s.kind === kind);
      if (sites.length) lines.push(`- ${label}: ${places(sites)}.`);
    }
  }
  lines.push(
    '',
    `${count(map.unresolved_calls, 'call')} in the workspace could not be resolved, so there may be more clients. The map does not say whether a server checks the message size: an old client is either rejected or read wrongly. Only C sources are read, not C++.`,
  );
  return lines.join('\n');
}

/** Build the API response for GET /api/workspaces/:id/qnx/map. */
export function buildQnxMapResponse(
  raw: RawQnxIpcMap,
  filters: { struct?: string } = {},
): QnxMapResponse {
  const { hubs, unresolved, unresolvedCount } = parseRawQnxMap(raw);
  const filteredHubs =
    filters.struct === undefined
      ? hubs
      : hubs
          .map((h) => ({
            ...h,
            payload: h.payload.filter((p) => p.schema === filters.struct),
          }))
          .filter((h) => h.payload.length > 0);
  const summaryModel = summarizeQnxMap(
    { hubs: filteredHubs, unresolved: raw.unresolved ?? [] },
    filters.struct,
  );
  return {
    paths: filteredHubs,
    unresolved,
    unresolved_calls: unresolvedCount,
    complete: unresolvedCount === 0,
    summary: describeQnxMap(summaryModel).replace(/\s*\[ev:[^\]]+\]/g, ''),
  };
}

/**
 * Build the API response for GET /api/workspaces/:id/qnx/impact.
 * Returns null if `struct` does not appear on any matching path.
 */
export function buildQnxImpactResponse(
  raw: RawQnxIpcMap,
  struct: string,
  exactPath?: string,
): QnxImpactResponse | null {
  const { hubs, unresolvedCount } = parseRawQnxMap(raw);
  const matchingHubs = hubs.filter((h) => exactPath === undefined || h.name === exactPath);

  const pathGroups: QnxImpactPathGroup[] = [];
  const allRebuild: QnxImpactSite[] = [];
  const allOwnCopy: QnxImpactSite[] = [];
  const allUnknown: QnxImpactSite[] = [];
  let definedIn = '';
  let fields: string[] = [];

  for (const hub of matchingHubs) {
    const payload = hub.payload.find((p) => p.schema === struct);
    if (!payload) continue;
    if (!definedIn) {
      definedIn = payload.defined_in;
      fields = payload.fields.map((f) => `${f.path} ${f.type}`);
    }
    const classified = classifyStructClients(hub, struct);
    const rebuild = classified.rebuild.map((c) => toImpactSite(hub.name, c));
    const editCopy = classified.edit_copy_then_rebuild.map((c) =>
      toImpactSite(hub.name, c, payload.copies),
    );
    const unknown = classified.definition_unknown.map((c) => toImpactSite(hub.name, c));
    allRebuild.push(...rebuild);
    allOwnCopy.push(...editCopy);
    allUnknown.push(...unknown);
    pathGroups.push({
      path: hub.name,
      service: hub.service,
      servers: hub.servers.map((s) => `${s.repo}/${s.path}:${s.line}`),
      defined_in: payload.defined_in,
      conditional: payload.conditional,
      own_copies: payload.copies,
      rebuild,
      edit_copy_then_rebuild: editCopy,
      definition_unknown: unknown,
    });
  }

  if (pathGroups.length === 0) return null;

  const summaryModel = summarizeQnxMap(
    { hubs: matchingHubs, unresolved: raw.unresolved ?? [] },
    struct,
  );

  return {
    struct,
    defined_in: definedIn,
    fields,
    rebuild: allRebuild,
    edit_copy_then_rebuild: allOwnCopy,
    definition_unknown: allUnknown,
    paths: pathGroups,
    unresolved_calls: unresolvedCount,
    complete: unresolvedCount === 0,
    summary: describeQnxMap(summaryModel).replace(/\s*\[ev:[^\]]+\]/g, ''),
  };
}

/**
 * True when a Lain error indicates the engine does not implement get_qnx_ipc_map. v0.16.3 answers an
 * unknown tool with plain text, which the adapter reports as unparseable. Other errors also name the
 * tool (a timeout, a rejection), so the name alone proves nothing.
 */
export function isQnxUnsupportedError(err: unknown): boolean {
  let msg: string;
  if (err instanceof Error) {
    msg = err.message;
  } else if (typeof err === 'object' && err !== null) {
    const obj = err as { message?: unknown; cause?: unknown };
    msg = `${String(obj.message ?? '')} ${JSON.stringify(obj.cause ?? '')}`;
  } else {
    msg = String(err);
  }
  return /unknown tool|tool.*not found|method not found|-32601|not supported|unparseable content\[0\]\.text for get_qnx_ipc_map/i.test(
    msg,
  );
}
