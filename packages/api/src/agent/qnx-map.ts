// Resumen de get_qnx_ipc_map para el asistente: por path y struct, qué sitios arregla una
// recompilación y cuáles no. Determinista: el modelo recibe la separación hecha.

import { type QnxHub, QnxHubSchema } from '@parallax/shared/domain';

type Client = QnxHub['clients'][number];

interface SiteGroup {
  repo: string;
  path: string;
  lines: number[];
  /** El id del primer sitio: citable por todo el grupo. */
  id: string | null;
}

export interface QnxMapSummary {
  note: string;
  paths: Array<{
    path: string;
    service: string;
    servers: string[];
    messages: Array<{
      struct: string;
      header: string;
      fields: string[];
      own_copies: string[];
      rebuild_fixes: SiteGroup[];
      rebuild_does_not_fix: SiteGroup[];
      definition_unknown: SiteGroup[];
    }>;
    /** Sitios que no llevan struct: aperturas, waitfor y envíos sin tipo conocido. */
    other_sites: Array<SiteGroup & { kind: string }>;
  }>;
  unresolved_calls: number;
}

const NOTE =
  'rebuild_fixes: clients that include the same header as the server. rebuild_does_not_fix: clients with their own copy of the struct; that copy must be edited first. The map does not say whether the server checks the message size. unresolved_calls may hide more clients (see list_unresolved).';

function group(clients: readonly Client[]): SiteGroup[] {
  const byFile = new Map<string, SiteGroup>();
  for (const c of clients) {
    const key = `${c.repo}/${c.path}`;
    const g = byFile.get(key) ?? { repo: c.repo, path: c.path, lines: [], id: c.id ?? null };
    g.lines.push(c.line);
    byFile.set(key, g);
  }
  for (const g of byFile.values()) g.lines.sort((a, b) => a - b);
  return [...byFile.values()];
}

export function summarizeQnxMap(
  raw: { hubs?: unknown[]; unresolved?: unknown[] },
  struct?: string,
): QnxMapSummary {
  const paths: QnxMapSummary['paths'] = [];
  for (const candidate of raw.hubs ?? []) {
    const parsed = QnxHubSchema.safeParse(candidate);
    if (!parsed.success) continue;
    const hub = parsed.data;
    const payload = hub.payload.filter((p) => struct === undefined || p.schema === struct);
    if (struct !== undefined && payload.length === 0) continue;
    const sites = (name: string, association: string) =>
      group(hub.clients.filter((c) => c.struct === name && c.association === association));
    const untyped = hub.clients.filter((c) => c.struct === null);
    paths.push({
      path: hub.name,
      service: hub.service,
      servers: hub.servers.map((s) => `${s.repo}/${s.path}:${s.line}`),
      messages: payload.map((p) => ({
        struct: p.schema,
        header: p.defined_in,
        fields: p.fields.map((f) => `${f.path} ${f.type}`),
        own_copies: p.copies,
        rebuild_fixes: sites(p.schema, 'shared'),
        rebuild_does_not_fix: sites(p.schema, 'local_copy'),
        definition_unknown: sites(p.schema, 'unresolved'),
      })),
      other_sites: [...new Set(untyped.map((c) => c.site_kind))].flatMap((kind) =>
        group(untyped.filter((c) => c.site_kind === kind)).map((g) => ({ kind, ...g })),
      ),
    });
  }
  return {
    note:
      paths.length === 0
        ? 'No path in the map matches. Sends the engine could not type are in list_unresolved.'
        : NOTE,
    paths,
    unresolved_calls: raw.unresolved?.length ?? 0,
  };
}

/** Los argumentos del mapa que se leen en la propia pregunta: un struct y un path. */
export function qnxArgsIn(question: string): { struct?: string; path_prefix?: string } {
  const struct =
    /\b[A-Za-z]\w*_t\b/.exec(question)?.[0] ?? /\bstruct ([A-Za-z]\w*_\w+)/.exec(question)?.[1];
  const path = /\/dev\/[\w/-]*\w/.exec(question)?.[0];
  return { ...(struct ? { struct } : {}), ...(path ? { path_prefix: path } : {}) };
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
const places = (groups: readonly SiteGroup[]): string =>
  groups
    .map((g) => `${g.repo}/${g.path}:${g.lines.join(',')}${g.id ? ` [ev:${g.id}]` : ''}`)
    .join('; ');
const sends = (groups: readonly SiteGroup[]): string =>
  count(
    groups.reduce((n, g) => n + g.lines.length, 0),
    'send site',
  );

/** El mapa en frases: un modelo pequeño lee mejor esto que el JSON. */
export function describeQnxMap(map: QnxMapSummary): string {
  const lines: string[] = [];
  for (const p of map.paths) {
    lines.push(`${p.path}: server ${p.servers.join(', ') || 'unknown'} (service ${p.service}).`);
    for (const m of p.messages) {
      lines.push(`- ${m.struct} on ${p.path}, defined in ${m.header}: ${m.fields.join(', ')}.`);
      if (m.rebuild_fixes.length)
        lines.push(`  - A rebuild fixes ${sends(m.rebuild_fixes)}: ${places(m.rebuild_fixes)}.`);
      if (m.rebuild_does_not_fix.length)
        lines.push(
          `  - A rebuild alone does NOT fix ${sends(m.rebuild_does_not_fix)}: ${places(m.rebuild_does_not_fix)}. They use their own copy of the struct, which must be edited first: ${m.own_copies.join(', ')}.`,
        );
      if (m.definition_unknown.length)
        lines.push(
          `  - Definition unknown for ${sends(m.definition_unknown)}: ${places(m.definition_unknown)}.`,
        );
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
    `${count(map.unresolved_calls, 'call')} in the workspace could not be resolved, so there may be more clients. The map does not say whether a server checks the message size: an old client is either rejected or read wrongly.`,
  );
  return lines.join('\n');
}
