import type {
  QnxContractSnapshot,
  QnxHub,
  QnxImpactResponse,
  QnxSnapshotDiff,
} from '@parallax/shared/domain';
import type * as React from 'react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiEndpointNotImplemented } from '../api/client.js';
import { useQnxDiff, useQnxExport, useQnxImpact, useQnxMap, useWorkspace } from '../api/hooks.js';

type HubClient = QnxHub['clients'][number];

function associationBadge(c: HubClient): { label: string; tone: string } {
  if (c.struct === null) {
    if (c.site_kind === 'connect') return { label: 'opens path', tone: 'border-border text-muted' };
    if (c.site_kind === 'waitfor')
      return { label: 'startup waitfor', tone: 'border-border text-muted' };
    return { label: 'unknown', tone: 'border-border-strong text-muted' };
  }
  if (c.association === 'shared') {
    return { label: 'shared header', tone: 'border-deterministic text-fg' };
  }
  if (c.association === 'local_copy') {
    return { label: 'own copy', tone: 'border-warning text-warning' };
  }
  return { label: 'unknown', tone: 'border-dashed border-inferred text-warning' };
}

function groupClientsByRepo(clients: readonly HubClient[]): Array<[string, HubClient[]]> {
  const map = new Map<string, HubClient[]>();
  for (const c of clients) {
    const list = map.get(c.repo) ?? [];
    list.push(c);
    map.set(c.repo, list);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function impactHeadline(impact: QnxImpactResponse): string {
  const rebuildCount = impact.rebuild.length;
  const copyCount = impact.edit_copy_then_rebuild.length;
  const unknownCount = impact.definition_unknown.length;
  const parts = [
    `${rebuildCount} ${rebuildCount === 1 ? 'site needs' : 'sites need'} a rebuild.`,
    `${copyCount} ${copyCount === 1 ? 'needs its' : 'need their'} copy edited first.`,
  ];
  if (unknownCount > 0) {
    parts.push(
      `${unknownCount} ${unknownCount === 1 ? 'site has' : 'sites have'} an unknown definition.`,
    );
  }
  return parts.join(' ');
}

function ImpactPanel({
  impact,
  onClear,
}: {
  impact: QnxImpactResponse;
  onClear: () => void;
}): React.ReactElement {
  return (
    <section
      aria-label="Struct impact"
      className="rounded-xl border border-accent/40 bg-surface p-4 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-muted">
            Pre-edit impact for struct
          </div>
          <h2 className="font-mono text-lg font-semibold">{impact.struct}</h2>
          <p className="text-xs text-muted">
            Defined in <span className="font-mono">{impact.defined_in}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClear}
          className="rounded-lg border border-border-strong px-2.5 py-1 text-xs text-muted hover:text-fg"
        >
          Clear selection
        </button>
      </div>

      <p className="text-sm font-medium">{impactHeadline(impact)}</p>

      <div className="rounded-lg border border-border bg-bg p-3 text-xs text-muted space-y-1">
        <p>
          <strong>Shared header</strong> does not mean clients are already rebuilt.{' '}
          <strong>Own copy</strong> means a rebuild alone does not fix them—edit their copy first.
        </p>
        <p>
          The map does not say whether the server checks the message size: an old client is either
          rejected or misread. Only C sources are read, not C++.
        </p>
        {!impact.complete && (
          <p className="text-warning">
            Incomplete coverage: {impact.unresolved_calls} unresolved call
            {impact.unresolved_calls === 1 ? '' : 's'} in this workspace may hide more clients.
          </p>
        )}
      </div>

      <div>
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted mb-1">
          Fields in declaration order (the order is the contract)
        </h3>
        <ol className="list-decimal pl-6 text-xs font-mono space-y-0.5">
          {impact.fields.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ol>
      </div>

      <div className="space-y-3">
        {impact.paths.map((group) => (
          <div
            key={`${group.service}:${group.path}`}
            className="rounded-lg border border-border bg-bg p-3 space-y-2"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-mono text-sm font-semibold">{group.path}</span>
              <span className="text-xs text-muted">
                server {group.servers.join(', ') || group.service}
              </span>
            </div>

            {group.edit_copy_then_rebuild.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs font-medium text-warning">
                  Own copy — edit copy first, then rebuild ({group.edit_copy_then_rebuild.length})
                </div>
                {group.own_copies.length > 0 && (
                  <p className="text-xs text-muted">
                    Header to edit first:{' '}
                    <span className="font-mono text-fg">{group.own_copies.join(', ')}</span>
                  </p>
                )}
                <ul className="space-y-1 text-xs">
                  {group.edit_copy_then_rebuild.map((s) => (
                    <li
                      key={`${s.repo}/${s.file}:${s.line}`}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <span className="font-mono">
                        {s.repo}/{s.file}:{s.line}
                      </span>
                      <span className="rounded-full border border-warning px-2 py-0.5 text-[11px] text-warning">
                        own copy
                      </span>
                      {s.binding === 'prefix' && (
                        <span className="rounded-full border border-dashed border-inferred px-2 py-0.5 text-[11px] text-warning">
                          inferred (prefix {s.confidence.toFixed(2)})
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {group.rebuild.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs font-medium text-fg">
                  Shared header — rebuild required ({group.rebuild.length})
                </div>
                <ul className="space-y-1 text-xs">
                  {group.rebuild.map((s) => (
                    <li
                      key={`${s.repo}/${s.file}:${s.line}`}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <span className="font-mono">
                        {s.repo}/{s.file}:{s.line}
                      </span>
                      <span className="rounded-full border border-deterministic px-2 py-0.5 text-[11px]">
                        shared header
                      </span>
                      {s.binding === 'prefix' && (
                        <span className="rounded-full border border-dashed border-inferred px-2 py-0.5 text-[11px] text-warning">
                          inferred (prefix {s.confidence.toFixed(2)})
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {group.definition_unknown.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs font-medium text-warning">
                  Definition unknown ({group.definition_unknown.length})
                </div>
                <ul className="space-y-1 text-xs">
                  {group.definition_unknown.map((s) => (
                    <li
                      key={`${s.repo}/${s.file}:${s.line}`}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <span className="font-mono">
                        {s.repo}/{s.file}:{s.line}
                      </span>
                      <span className="rounded-full border border-dashed border-inferred px-2 py-0.5 text-[11px] text-warning">
                        unknown
                      </span>
                      {s.binding === 'prefix' && (
                        <span className="rounded-full border border-dashed border-inferred px-2 py-0.5 text-[11px] text-warning">
                          inferred (prefix {s.confidence.toFixed(2)})
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function QnxMessagePaths(): React.ReactElement {
  const { orgId } = useParams<{ orgId: string }>();
  const wsQuery = useWorkspace(orgId);
  const mapQuery = useQnxMap(orgId);
  const [selectedStruct, setSelectedStruct] = useState<string | null>(null);
  const [exportFormat, setExportFormat] = useState<'json' | 'mermaid' | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [baselineText, setBaselineText] = useState('');
  const [baselineError, setBaselineError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const impactQuery = useQnxImpact(orgId, selectedStruct);
  const exportQuery = useQnxExport(orgId, exportFormat);
  const diffMutation = useQnxDiff(orgId);

  if (mapQuery.isPending) {
    return <p className="p-6 text-sm text-muted">Reading QNX message paths from the engine…</p>;
  }

  if (mapQuery.isError) {
    const unsupported = mapQuery.error instanceof ApiEndpointNotImplemented;
    return (
      <div className="mx-auto max-w-5xl p-6 space-y-2">
        <h1 className="text-2xl font-bold">Message paths</h1>
        <p className="text-sm text-muted">
          {unsupported
            ? 'QNX message map is not supported by this engine.'
            : 'Could not load the QNX message map from the engine.'}
        </p>
      </div>
    );
  }

  const data = mapQuery.data;
  if (!data) return <p className="p-6 text-sm text-muted">No QNX message map available.</p>;

  const structs = [...new Set(data.paths.flatMap((h) => h.payload.map((p) => p.schema)))].sort();

  const exportText =
    exportQuery.data == null
      ? ''
      : 'mermaid' in exportQuery.data
        ? exportQuery.data.mermaid
        : JSON.stringify(exportQuery.data, null, 2);

  const handleCopyExport = async () => {
    if (!exportText || !navigator.clipboard) return;
    await navigator.clipboard.writeText(exportText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadJson = () => {
    if (!exportText || exportFormat !== 'json') return;
    const blob = new Blob([exportText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qnx-contracts-${orgId ?? 'workspace'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadBaseline = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBaselineText(await file.text());
    setBaselineError(null);
  };

  const handleRunDiff = () => {
    setBaselineError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(baselineText);
    } catch {
      setBaselineError(
        'Invalid JSON snapshot. Export a JSON snapshot first, then upload or paste it here.',
      );
      return;
    }
    diffMutation.mutate(parsed as QnxContractSnapshot);
  };

  const diffResult: QnxSnapshotDiff | undefined = diffMutation.data;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-6 pb-24">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-muted mb-1">
            {wsQuery.data?.workspace?.name ?? orgId}
          </div>
          <h1 className="text-2xl font-bold">Message paths</h1>
          <p className="mt-1 text-sm text-muted">
            QNX namespace paths, servers, client send sites, message layouts, and startup waits.
            Only C sources are read, not C++.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setExportFormat(exportFormat === 'json' ? null : 'json')}
            aria-pressed={exportFormat === 'json'}
            className="rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-fg hover:border-accent"
          >
            Export snapshot (JSON)
          </button>
          <button
            type="button"
            onClick={() => setExportFormat(exportFormat === 'mermaid' ? null : 'mermaid')}
            aria-pressed={exportFormat === 'mermaid'}
            className="rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-fg hover:border-accent"
          >
            Mermaid diagram
          </button>
          <button
            type="button"
            onClick={() => setShowDiff((v) => !v)}
            aria-pressed={showDiff}
            className="rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-fg hover:border-accent"
          >
            Compare baseline (.json)
          </button>
        </div>
      </div>

      {showDiff && (
        <section
          aria-label="Compare baseline snapshot"
          className="rounded-xl border border-border bg-surface p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Compare baseline snapshot against live</h2>
              <p className="text-xs text-muted">
                Upload or paste a previously exported{' '}
                <span className="font-mono">qnx-contracts-*.json</span> to see struct layout hash
                changes, added/removed paths, and copied-header drift.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowDiff(false)}
              className="rounded-lg border border-border-strong px-2.5 py-1 text-xs text-muted hover:text-fg"
            >
              Close
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="cursor-pointer rounded-lg border border-border-strong bg-bg px-3 py-1.5 hover:border-accent">
              Upload .json file
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  void handleUploadBaseline(e);
                }}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              onClick={handleRunDiff}
              disabled={!baselineText.trim() || diffMutation.isPending}
              className="rounded-lg bg-accent px-3 py-1.5 font-medium text-accent-fg disabled:opacity-50"
            >
              {diffMutation.isPending ? 'Comparing…' : 'Compare with live'}
            </button>
          </div>
          <textarea
            aria-label="Baseline snapshot JSON"
            value={baselineText}
            onChange={(e) => {
              setBaselineText(e.target.value);
              setBaselineError(null);
            }}
            rows={4}
            placeholder="Paste a previously exported qnx-contracts-*.json snapshot..."
            className="w-full rounded-lg border border-border bg-bg p-2.5 font-mono text-xs text-fg"
          />
          {baselineError && <p className="text-xs text-warning">{baselineError}</p>}
          {diffMutation.isError && (
            <p className="text-xs text-warning">
              Could not compare baseline snapshot. Make sure it matches schema_version 1.
            </p>
          )}
          {diffResult && (
            <div className="rounded-lg border border-border bg-bg p-3 space-y-3 text-xs">
              <p className="font-medium text-fg">{diffResult.summary}</p>
              {diffResult.layout_changes.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-semibold text-warning">
                    Struct layout changes ({diffResult.layout_changes.length})
                  </div>
                  {diffResult.layout_changes.map((c) => (
                    <div
                      key={`${c.path}:${c.struct}`}
                      className="rounded border border-border bg-surface p-2.5 space-y-1"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono">
                        <span className="font-semibold">
                          {c.struct} on {c.path}
                        </span>
                        <span className="text-muted">
                          {c.old_hash} → {c.new_hash}
                        </span>
                      </div>
                      <div className="text-muted">
                        defined in <span className="font-mono">{c.defined_in}</span>
                      </div>
                      <div className="font-mono text-muted">before: {c.fields_old.join(', ')}</div>
                      <div className="font-mono text-fg">after: {c.fields_new.join(', ')}</div>
                      {c.own_copies.length > 0 && (
                        <div className="text-warning">
                          Own copies to update first:{' '}
                          <span className="font-mono">{c.own_copies.join(', ')}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {(diffResult.added_paths.length > 0 || diffResult.removed_paths.length > 0) && (
                <div className="space-y-1">
                  <div className="font-semibold">Path changes</div>
                  {diffResult.added_paths.map((p) => (
                    <div key={`add-${p}`} className="font-mono text-fg">
                      + {p}
                    </div>
                  ))}
                  {diffResult.removed_paths.map((p) => (
                    <div key={`rem-${p}`} className="font-mono text-warning">
                      - {p}
                    </div>
                  ))}
                </div>
              )}
              {(diffResult.added_copies.length > 0 || diffResult.removed_copies.length > 0) && (
                <div className="space-y-1">
                  <div className="font-semibold">Copied-header changes</div>
                  {diffResult.added_copies.map((c) => (
                    <div key={`addc-${c.struct}-${c.copy}`} className="font-mono text-warning">
                      + {c.struct}: {c.copy}
                    </div>
                  ))}
                  {diffResult.removed_copies.map((c) => (
                    <div key={`remc-${c.struct}-${c.copy}`} className="font-mono text-muted">
                      - {c.struct}: {c.copy}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {exportFormat && (
        <section
          aria-label="Contract export"
          className="rounded-xl border border-border bg-surface p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">
                {exportFormat === 'json'
                  ? 'Versionable QNX contract snapshot (JSON)'
                  : 'QNX message-passing Mermaid diagram'}
              </h2>
              <p className="text-xs text-muted">
                {exportFormat === 'json'
                  ? 'Deterministic JSON with canonical struct layout hashes and copied headers. Commit in Git and diff across releases via POST /qnx/diff.'
                  : 'Paste into Markdown docs to keep the QNX namespace and startup waitfor graph in sync with code.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {exportFormat === 'json' && exportText && (
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="rounded-lg border border-border-strong px-2.5 py-1 text-xs hover:border-accent"
                >
                  Download .json
                </button>
              )}
              {exportText && (
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyExport();
                  }}
                  className="rounded-lg border border-border-strong px-2.5 py-1 text-xs hover:border-accent"
                >
                  {copied ? 'Copied' : 'Copy'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setExportFormat(null)}
                className="rounded-lg border border-border-strong px-2.5 py-1 text-xs text-muted hover:text-fg"
              >
                Close
              </button>
            </div>
          </div>
          {exportQuery.isPending && <p className="text-xs text-muted">Generating export…</p>}
          {exportQuery.isError && (
            <p className="text-xs text-warning">Could not generate the export.</p>
          )}
          {exportText && (
            <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-bg p-3 font-mono text-xs">
              {exportText}
            </pre>
          )}
        </section>
      )}

      {/* Struct picker for pre-edit impact */}
      {structs.length > 0 && (
        <section
          aria-label="Message structs"
          className="rounded-xl border border-border bg-surface p-4 space-y-2"
        >
          <div className="text-xs font-medium uppercase tracking-wide text-muted">
            Check impact before editing a message struct
          </div>
          <div className="flex flex-wrap gap-2">
            {structs.map((name) => {
              const active = selectedStruct === name;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => setSelectedStruct(active ? null : name)}
                  aria-pressed={active}
                  className={`rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors ${
                    active
                      ? 'border-accent bg-accent-soft text-accent font-semibold'
                      : 'border-border-strong bg-bg text-fg hover:border-accent'
                  }`}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {selectedStruct && impactQuery.isPending && (
        <p className="text-sm text-muted">Checking impact for {selectedStruct}…</p>
      )}
      {selectedStruct && impactQuery.isError && (
        <p className="text-sm text-warning">Could not load impact for {selectedStruct}.</p>
      )}
      {selectedStruct && impactQuery.data && (
        <ImpactPanel impact={impactQuery.data} onClear={() => setSelectedStruct(null)} />
      )}

      {/* One row/card per path */}
      <section aria-label="QNX namespace paths" className="space-y-4">
        {data.paths.length === 0 ? (
          <p className="rounded-xl border border-border bg-surface p-4 text-sm text-muted">
            No QNX message paths were found in the indexed C repositories.
          </p>
        ) : (
          data.paths.map((hub) => {
            const byRepo = groupClientsByRepo(hub.clients);
            const contractHref = `/orgs/${orgId}/contracts/detail?${new URLSearchParams({
              key: `topic:qnx/${hub.name}`,
              service: hub.service,
            })}`;
            return (
              <article
                key={`${hub.service}:${hub.name}`}
                className="rounded-xl border border-border bg-surface"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border p-4">
                  <div className="space-y-0.5">
                    <Link
                      to={contractHref}
                      className="font-mono text-base font-semibold text-accent hover:underline"
                    >
                      {hub.name}
                    </Link>
                    <div className="text-xs text-muted">
                      {hub.servers.length > 0
                        ? hub.servers
                            .map(
                              (s) =>
                                `${s.repo}/${s.path}:${s.line} (${s.call}${s.directory ? ', directory' : ''}${s.default_path ? ', default path' : ''})`,
                            )
                            .join('; ')
                        : `service ${hub.service}`}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span>
                      {hub.clients.length} client site{hub.clients.length === 1 ? '' : 's'}
                    </span>
                    {hub.payload.length > 0 && (
                      <span>· {hub.payload.map((p) => p.schema).join(', ')}</span>
                    )}
                  </div>
                </div>

                {/* Clients grouped by repository */}
                <div className="p-4 space-y-3">
                  {byRepo.length === 0 ? (
                    <p className="text-xs text-muted">
                      No bound clients in the indexed C sources. Check unresolved calls below.
                    </p>
                  ) : (
                    byRepo.map(([repo, sites]) => (
                      <div key={repo} className="space-y-1">
                        <div className="font-mono text-xs font-semibold text-fg">
                          {repo}{' '}
                          <span className="font-normal text-muted">
                            ({sites.length} site{sites.length === 1 ? '' : 's'})
                          </span>
                        </div>
                        <ul className="space-y-1 pl-3 border-l border-border">
                          {sites.map((c) => {
                            const badge = associationBadge(c);
                            return (
                              <li
                                key={`${c.repo}/${c.path}:${c.line}:${c.site_kind}:${c.struct ?? ''}`}
                                className="flex flex-wrap items-center gap-2 text-xs"
                              >
                                <span className="font-mono">
                                  {c.path}:{c.line}
                                </span>
                                <span className="text-muted">
                                  {c.site_kind}
                                  {c.opens && c.opens !== hub.name ? ` on ${c.opens}` : ''}
                                  {c.struct ? ` · ${c.struct}` : ''}
                                </span>
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[11px] ${badge.tone}`}
                                >
                                  {badge.label}
                                </span>
                                {c.binding === 'prefix' && (
                                  <span className="rounded-full border border-dashed border-inferred px-2 py-0.5 text-[11px] text-warning">
                                    inferred (prefix {c.confidence.toFixed(2)})
                                  </span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))
                  )}

                  {/* Startup order: waitfor and image entries */}
                  {(hub.waitfor.length > 0 || hub.image.length > 0) && (
                    <div className="border-t border-border pt-3 text-xs space-y-1">
                      <div className="font-medium text-muted">Startup order &amp; image</div>
                      {hub.waitfor.map((w) => (
                        <div key={w.site} className="font-mono text-muted">
                          waitfor: {w.buildfile}:{w.line}
                          {w.binary ? ` → ${w.binary}` : ''}
                        </div>
                      ))}
                      {hub.image.map((img) => (
                        <div key={img.site} className="font-mono text-muted">
                          image: {img.target} ({img.buildfile}:{img.line})
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Unresolved calls — always shown, never hidden */}
      <section aria-label="Unresolved calls" className="rounded-xl border border-border bg-surface">
        <div className="border-b border-border p-4">
          <h2 className="text-sm font-semibold">
            Unresolved calls{' '}
            <span className="font-normal text-muted">({data.unresolved_calls})</span>
          </h2>
          <p className="text-xs text-muted">
            QNX calls whose target path or server could not be resolved statically. Any of these may
            reach a server in this workspace.
          </p>
        </div>
        {data.unresolved.length === 0 ? (
          <p className="p-4 text-xs text-muted">0 unresolved calls in the indexed C sources.</p>
        ) : (
          <ul>
            {data.unresolved.map((u) => (
              <li
                key={u.id ?? `${u.repo}/${u.path}:${u.line}:${u.reason}`}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs first:border-t-0"
              >
                <span className="font-mono">
                  {u.repo}/{u.path}:{u.line}
                </span>
                <span className="rounded-full border border-dashed border-inferred px-2 py-0.5 text-[11px] text-warning">
                  {u.reason}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
