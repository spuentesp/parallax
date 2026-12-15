// Versionable QNX contract snapshot, Mermaid system diagram renderer, and structural snapshot diff.
// Built on the exact same parsed QNX map as the REST API, MCP tools, and assistant.

import { createHash } from 'node:crypto';
import type {
  QnxContractSnapshot,
  QnxHub,
  QnxMermaidExport,
  QnxSnapshotDiff,
} from '@parallax/shared/domain';
import { parseRawQnxMap, type RawQnxIpcMap } from './index.js';

export interface SnapshotWorkspaceMeta {
  workspace: { id: string; name: string };
  repos: ReadonlyArray<{ id: string; uri: string; sha: string | null }>;
}

const CAVEATS = [
  'The map does not say whether a server checks the message size: an old client is either rejected or misread.',
  'Shared header does not mean a client is already rebuilt; own copy means a rebuild alone does not fix it.',
  'Bindings marked prefix (confidence 0.70) are inferred from a directory server, not proven at runtime.',
  'Only C sources are read, not C++. Compiler padding and alignment are not calculated.',
];

/** Canonical 16-hex SHA-256 prefix over the ordered field list (order is the contract). */
export function layoutHashOf(fields: readonly string[]): string {
  return createHash('sha256').update(fields.join('\n')).digest('hex').slice(0, 16);
}

/**
 * Build a deterministic, sorted QNX contract snapshot suitable for committing to Git
 * and diffing across board releases.
 */
export function buildQnxContractSnapshot(
  raw: RawQnxIpcMap,
  meta: SnapshotWorkspaceMeta,
): QnxContractSnapshot {
  const { hubs, unresolved, unresolvedCount } = parseRawQnxMap(raw);
  const sortedHubs = [...hubs].sort(
    (a, b) => a.name.localeCompare(b.name) || a.service.localeCompare(b.service),
  );

  const copyIndex = new Map<
    string,
    { struct: string; canonical_header: string; copies: Set<string>; paths: Set<string> }
  >();

  const paths = sortedHubs.map((hub) => {
    const servers = [...hub.servers]
      .map((s) => ({
        repo: s.repo,
        file: s.path,
        line: s.line,
        call: s.call,
        directory: s.directory,
        default_path: s.default_path,
      }))
      .sort(
        (a, b) => a.repo.localeCompare(b.repo) || a.file.localeCompare(b.file) || a.line - b.line,
      );

    const structs = [...hub.payload]
      .sort((a, b) => a.schema.localeCompare(b.schema) || a.defined_in.localeCompare(b.defined_in))
      .map((p) => {
        const fields = p.fields.map((f) => `${f.path} ${f.type}`);
        const ownCopies = [...new Set(p.copies)].sort();
        if (ownCopies.length > 0) {
          const key = `${p.schema}::${p.defined_in}`;
          const entry = copyIndex.get(key) ?? {
            struct: p.schema,
            canonical_header: p.defined_in,
            copies: new Set<string>(),
            paths: new Set<string>(),
          };
          for (const c of ownCopies) entry.copies.add(c);
          entry.paths.add(hub.name);
          copyIndex.set(key, entry);
        }
        return {
          schema: p.schema,
          defined_in: p.defined_in,
          conditional: p.conditional,
          fields,
          layout_hash: layoutHashOf(fields),
          own_copies: ownCopies,
        };
      });

    const clients = [...hub.clients]
      .map((c) => ({
        repo: c.repo,
        file: c.path,
        line: c.line,
        site_kind: c.site_kind,
        struct: c.struct,
        association: c.association,
        binding: c.binding,
        confidence: Math.round(c.confidence * 100) / 100,
        ...(c.opens ? { opens: c.opens } : {}),
      }))
      .sort(
        (a, b) =>
          a.repo.localeCompare(b.repo) ||
          a.file.localeCompare(b.file) ||
          a.line - b.line ||
          a.site_kind.localeCompare(b.site_kind),
      );

    const waitfor = [...hub.waitfor].sort(
      (a, b) => a.buildfile.localeCompare(b.buildfile) || a.line - b.line,
    );
    const image = [...hub.image].sort(
      (a, b) =>
        a.buildfile.localeCompare(b.buildfile) ||
        a.line - b.line ||
        a.target.localeCompare(b.target),
    );

    return {
      path: hub.name,
      service: hub.service,
      servers,
      structs,
      clients,
      waitfor,
      image,
    };
  });

  const copied_headers = [...copyIndex.values()]
    .map((e) => ({
      struct: e.struct,
      canonical_header: e.canonical_header,
      copies: [...e.copies].sort(),
      paths: [...e.paths].sort(),
    }))
    .sort(
      (a, b) =>
        a.struct.localeCompare(b.struct) || a.canonical_header.localeCompare(b.canonical_header),
    );

  const sortedRepos = [...meta.repos]
    .map((r) => ({ id: r.id, uri: r.uri, sha: r.sha }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const sortedUnresolved = [...unresolved].sort(
    (a, b) =>
      a.repo.localeCompare(b.repo) ||
      a.path.localeCompare(b.path) ||
      a.line - b.line ||
      a.reason.localeCompare(b.reason),
  );

  return {
    schema_version: 1,
    workspace: { id: meta.workspace.id, name: meta.workspace.name },
    repos: sortedRepos,
    paths,
    copied_headers,
    unresolved: sortedUnresolved,
    unresolved_calls: unresolvedCount,
    complete: unresolvedCount === 0,
    caveats: CAVEATS,
  };
}

function mermaidId(prefix: string, raw: string): string {
  const safe = raw.replace(/[^A-Za-z0-9_]/g, '_');
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 6);
  return `${prefix}_${safe}_${hash}`;
}

function quoteLabel(text: string): string {
  return `"${text.replaceAll('"', "'")}"`;
}

function edgeLabelForRepoClients(clients: ReadonlyArray<QnxHub['clients'][number]>): {
  label: string;
  inferred: boolean;
} {
  const sends = clients.filter((c) => c.site_kind === 'send');
  const structs = [
    ...new Set(sends.map((c) => c.struct).filter((s): s is string => s !== null)),
  ].sort();
  const assocs = new Set(sends.map((c) => c.association).filter((a): a is string => a !== null));
  const inferred = clients.some((c) => c.binding === 'prefix');

  const parts: string[] = [];
  if (structs.length > 0) parts.push(structs.join(', '));
  else if (sends.length > 0)
    parts.push(`${sends.length} untyped send${sends.length === 1 ? '' : 's'}`);
  else parts.push([...new Set(clients.map((c) => c.site_kind))].sort().join(', '));

  const assocLabels: string[] = [];
  if (assocs.has('shared')) assocLabels.push('shared header');
  if (assocs.has('local_copy')) assocLabels.push('own copy');
  if (assocs.has('unresolved')) assocLabels.push('unknown');
  if (assocLabels.length > 0) parts.push(assocLabels.join(' + '));

  if (inferred) {
    const conf = clients.find((c) => c.binding === 'prefix')?.confidence ?? 0.7;
    parts.push(`inferred prefix ${conf.toFixed(2)}`);
  }

  return { label: parts.join(' · '), inferred };
}

/** Render a QNX IPC map as a deterministic Mermaid `flowchart LR` diagram. */
export function renderQnxMermaid(raw: RawQnxIpcMap): QnxMermaidExport {
  const { hubs, unresolvedCount } = parseRawQnxMap(raw);
  const sortedHubs = [...hubs].sort(
    (a, b) => a.name.localeCompare(b.name) || a.service.localeCompare(b.service),
  );

  const lines: string[] = ['flowchart LR'];
  const declared = new Set<string>();
  const addNode = (id: string, decl: string) => {
    if (declared.has(id)) return;
    declared.add(id);
    lines.push(`  ${decl}`);
  };

  for (const hub of sortedHubs) {
    const pathId = mermaidId('path', `${hub.service}:${hub.name}`);
    const structsNote =
      hub.payload.length > 0
        ? ` (${hub.payload
            .map((p) => p.schema)
            .sort()
            .join(', ')})`
        : '';
    addNode(pathId, `${pathId}[${quoteLabel(`${hub.name}${structsNote}`)}]`);

    const serverId = mermaidId('svc', hub.service);
    const calls = [...new Set(hub.servers.map((s) => s.call))].sort().join('/');
    addNode(serverId, `${serverId}(${quoteLabel(`server: ${hub.service}`)})`);
    lines.push(`  ${serverId} -->|${quoteLabel(calls || 'serves')}| ${pathId}`);

    const byRepo = new Map<string, Array<QnxHub['clients'][number]>>();
    for (const c of hub.clients) {
      if (c.site_kind === 'waitfor') continue;
      const list = byRepo.get(c.repo) ?? [];
      list.push(c);
      byRepo.set(c.repo, list);
    }
    for (const [repo, clients] of [...byRepo.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const clientId = mermaidId('cli', repo);
      addNode(clientId, `${clientId}(${quoteLabel(`client: ${repo}`)})`);
      const { label, inferred } = edgeLabelForRepoClients(clients);
      const arrow = inferred ? '-.->' : '-->';
      lines.push(`  ${clientId} ${arrow}|${quoteLabel(label)}| ${pathId}`);
    }

    for (const wf of hub.waitfor) {
      const wfKey = `${wf.buildfile}:${wf.line}`;
      const wfId = mermaidId('wf', wfKey);
      addNode(wfId, `${wfId}[/${quoteLabel(`startup: ${wfKey}`)}/]`);
      lines.push(`  ${wfId} -.->|${quoteLabel('waitfor')}| ${pathId}`);
    }
  }

  if (unresolvedCount > 0) {
    lines.push(
      `  %% ${unresolvedCount} unresolved QNX call${unresolvedCount === 1 ? '' : 's'} omitted from graph (coverage incomplete; C only)`,
    );
  }

  return {
    format: 'mermaid',
    mermaid: lines.join('\n'),
    unresolved_calls: unresolvedCount,
    complete: unresolvedCount === 0,
  };
}

/** Structurally diff a baseline QNX contract snapshot against a newer snapshot. */
export function diffQnxSnapshots(
  baseline: QnxContractSnapshot,
  current: QnxContractSnapshot,
): QnxSnapshotDiff {
  const basePaths = new Map(baseline.paths.map((p) => [`${p.service}:${p.path}`, p]));
  const currPaths = new Map(current.paths.map((p) => [`${p.service}:${p.path}`, p]));

  const added_paths = [...currPaths.entries()]
    .filter(([k]) => !basePaths.has(k))
    .map(([, p]) => p.path)
    .sort();
  const removed_paths = [...basePaths.entries()]
    .filter(([k]) => !currPaths.has(k))
    .map(([, p]) => p.path)
    .sort();

  const layout_changes: QnxSnapshotDiff['layout_changes'] = [];
  const added_structs: QnxSnapshotDiff['added_structs'] = [];
  const removed_structs: QnxSnapshotDiff['removed_structs'] = [];

  for (const [key, curr] of currPaths) {
    const prev = basePaths.get(key);
    if (!prev) continue;
    const prevStructs = new Map(prev.structs.map((s) => [s.schema, s]));
    const currStructs = new Map(curr.structs.map((s) => [s.schema, s]));
    for (const [name, cs] of currStructs) {
      const ps = prevStructs.get(name);
      if (!ps) {
        added_structs.push({ path: curr.path, struct: name });
      } else if (ps.layout_hash !== cs.layout_hash) {
        layout_changes.push({
          path: curr.path,
          struct: name,
          defined_in: cs.defined_in,
          old_hash: ps.layout_hash,
          new_hash: cs.layout_hash,
          fields_old: ps.fields,
          fields_new: cs.fields,
          own_copies: cs.own_copies,
        });
      }
    }
    for (const name of prevStructs.keys()) {
      if (!currStructs.has(name)) {
        removed_structs.push({ path: prev.path, struct: name });
      }
    }
  }

  const copySet = (snap: QnxContractSnapshot) => {
    const out = new Map<string, { struct: string; copy: string }>();
    for (const entry of snap.copied_headers) {
      for (const copy of entry.copies) {
        out.set(`${entry.struct}::${copy}`, { struct: entry.struct, copy });
      }
    }
    return out;
  };
  const prevCopies = copySet(baseline);
  const currCopies = copySet(current);
  const added_copies = [...currCopies.entries()]
    .filter(([k]) => !prevCopies.has(k))
    .map(([, v]) => v)
    .sort((a, b) => a.struct.localeCompare(b.struct) || a.copy.localeCompare(b.copy));
  const removed_copies = [...prevCopies.entries()]
    .filter(([k]) => !currCopies.has(k))
    .map(([, v]) => v)
    .sort((a, b) => a.struct.localeCompare(b.struct) || a.copy.localeCompare(b.copy));

  const complete = baseline.complete && current.complete;
  const parts: string[] = [];
  if (layout_changes.length > 0) {
    parts.push(
      `${layout_changes.length} struct layout change${layout_changes.length === 1 ? '' : 's'} detected.`,
    );
  }
  if (added_paths.length > 0 || removed_paths.length > 0) {
    parts.push(`${added_paths.length} added path(s), ${removed_paths.length} removed path(s).`);
  }
  if (added_copies.length > 0 || removed_copies.length > 0) {
    parts.push(`${added_copies.length} added header cop(ies), ${removed_copies.length} removed.`);
  }
  if (parts.length === 0) {
    parts.push('No differences found between the baseline and current QNX contract snapshots.');
  }
  parts.push(
    `Unresolved calls: ${baseline.unresolved_calls} before, ${current.unresolved_calls} now (${complete ? 'no unresolved calls in indexed C sources' : 'coverage is incomplete'}). Only C sources are read, not C++.`,
  );

  return {
    added_paths,
    removed_paths,
    layout_changes,
    added_structs,
    removed_structs,
    added_copies,
    removed_copies,
    unresolved_before: baseline.unresolved_calls,
    unresolved_after: current.unresolved_calls,
    complete,
    summary: parts.join(' '),
  };
}
