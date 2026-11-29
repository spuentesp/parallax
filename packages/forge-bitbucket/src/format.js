// The pull request comment, as Bitbucket Markdown. Pure: it only formats what the review returned,
// so every fact in it comes from Parallax (the code graph), never from this formatter.

export const HEADER = '### Parallax impact';
export const FOOTER_MARK = 'Posted by Parallax for Bitbucket';

const MAX_FINDINGS = 6;
const MAX_UNCOMPARED = 5;
const MAX_TARGETS = 4;
const MAX_CONSUMERS = 5;
const MAX_CONTACTS = 3;

const JIRA_KEY = /\b([A-Z][A-Z0-9]+-\d+)\b/;

/** The first Jira key in the branch name or the title (branch first: that is Jira's own rule). */
export function jiraKeyOf({ branch, title }) {
  return JIRA_KEY.exec(branch ?? '')?.[1] ?? JIRA_KEY.exec(title ?? '')?.[1] ?? null;
}

const proof = (provenance) =>
  provenance === 'deterministic'
    ? 'proven by code'
    : provenance === 'inferred'
      ? 'inferred'
      : 'unknown';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function findingLine(f) {
  const repos = Object.entries(f.affectedByRepo ?? {})
    .map(([repo, n]) => `${repo} (${n})`)
    .join(', ');
  const who =
    f.affectedDistinct > 0
      ? `${plural(f.affectedDistinct, 'consumer')}${repos ? `: ${repos}` : ''}`
      : 'no consumer found';
  const compat = f.compat ? `**${f.compat}**` : '**Change**';
  const cls =
    f.class === 'Verified'
      ? 'proven by the engine'
      : f.class === 'NoKnownImpact'
        ? 'no known impact'
        : 'needs investigation';
  return `- ${compat} · \`${f.endpoint}\` ${f.change ?? ''} · ${cls} · ${who}`;
}

function changedSection(a, { repo, base, head }) {
  const lines = [
    `**What this pull request changed** (code graph, ${repo} ${base ?? '?'}..${head})`,
    '',
  ];
  for (const f of (a.findings ?? []).slice(0, MAX_FINDINGS)) lines.push(findingLine(f));
  if ((a.findingsTotal ?? 0) > MAX_FINDINGS)
    lines.push(`- …and ${a.findingsTotal - MAX_FINDINGS} more`);
  if ((a.findingsTotal ?? 0) === 0) lines.push('- No definite contract change.');
  const uncompared = a.couldNotCompare ?? [];
  if (uncompared.length > 0) {
    const names = uncompared
      .slice(0, MAX_UNCOMPARED)
      .map((u) => `\`${u.endpoint}\``)
      .join(', ');
    const more =
      uncompared.length > MAX_UNCOMPARED ? ` and ${uncompared.length - MAX_UNCOMPARED} more` : '';
    lines.push(
      `- ${plural(a.counts?.couldNotCompare ?? uncompared.length, 'method')} in changed interface files could not be compared (no schema): ${names}${more}. That is not evidence that they changed.`,
    );
  }
  const ci = a.codeImpact;
  if (ci && (ci.symbolsTotal ?? 0) > 0) {
    lines.push(
      `- Code: ${plural(ci.symbolsTotal, 'symbol')} edited in ${ci.repo}${ci.highestRisk ? `, highest risk ${ci.highestRisk}` : ''}${ci.untestedTotal ? `, ${ci.untestedTotal} untested` : ''}.`,
    );
  }
  if (a.coverage && a.coverage.complete === false) {
    lines.push('- Coverage is incomplete: an empty result does not prove there is no impact.');
  }
  return lines;
}

function predictedSection(expected) {
  const targets = expected?.targets ?? [];
  if (targets.length === 0) {
    return [
      '**What the description predicts**',
      '',
      '- It names no service or endpoint that Parallax knows.',
    ];
  }
  const lines = ['**What the description predicts**', ''];
  for (const t of targets.slice(0, MAX_TARGETS)) {
    const consumers = (t.consumers ?? [])
      .slice(0, MAX_CONSUMERS)
      .map((c) => `${c.service} (${proof(c.provenance)})`)
      .join(', ');
    const total = t.consumersTotal ?? (t.consumers ?? []).length;
    lines.push(
      `- \`${t.node.label}\` (${t.node.kind}): ${total === 0 ? 'no consumer found' : `${plural(total, 'consumer')}: ${consumers}${total > MAX_CONSUMERS ? ', …' : ''}`}`,
    );
  }
  return lines;
}

// True when `url` is on the same site as `base` (same host). Any parse failure
// counts as "not the same site": we only show an owner when we can verify it.
function sameSiteHost(url, base) {
  try {
    return new URL(url).host === new URL(base).host;
  } catch {
    return false;
  }
}

// Who to talk to: the owners stored on the server (written by people on each
// service's Confluence page; the Jira/Confluence app synced them). Each line says
// where the owner came from. Never invented: a service without a stored owner
// does not appear here.
//
// All Forge installs share one server org, so annotations from any judge's
// Confluence can reach this comment. An owner is only shown when its source page
// URL is on the same site as the configured JIRA_BASE_URL (same host); otherwise
// it is omitted.
function talkToSection(contacts, jiraBase) {
  const list = (contacts ?? [])
    .filter((c) => c.owner && c.sourceUrl && jiraBase && sameSiteHost(c.sourceUrl, jiraBase))
    .slice(0, MAX_CONTACTS);
  if (list.length === 0) return [];
  const lines = ['**Talk to**', ''];
  for (const c of list) {
    const crit = c.criticality ? `, ${String(c.criticality).toLowerCase()} criticality` : '';
    lines.push(
      `- **${c.owner}** (owns ${c.service}${crit}) — owner written on [the service's Confluence page](${c.sourceUrl}).`,
    );
  }
  return lines;
}

/**
 * @param review    what reviewCommits returned ({ expected, contacts, pullRequest, nextSteps } or { error })
 * @param pr        { repo, base, head, branch, title }
 * @param jiraBase  e.g. https://example.atlassian.net (optional: the ticket key is linked when set,
 *                  and owners are shown only when their source page URL is on this same site)
 */
export function formatComment(review, pr, { jiraBase } = {}) {
  const key = jiraKeyOf(pr);
  const ticket = key
    ? jiraBase
      ? `[${key}](${jiraBase.replace(/\/$/, '')}/browse/${key})`
      : key
    : null;
  const out = [HEADER];

  if (review?.error) {
    out.push(`Parallax could not review this pull request: ${review.error}`);
  } else {
    const p = review.pullRequest ?? {};
    if (p.assessment) {
      out.push(
        `**${p.drift?.headline ?? 'Analysis found.'}**`,
        '',
        ...changedSection(p.assessment, pr),
      );
    } else {
      out.push(`**${p.note ?? 'These commits have not been analysed by Parallax yet.'}**`);
    }
    out.push('', ...predictedSection(review.expected));
    const contacts = talkToSection(review.contacts, jiraBase);
    if (contacts.length > 0) out.push('', ...contacts);
    const steps = p.nextSteps ?? review.nextSteps ?? [];
    if (steps.length > 0) {
      out.push('', '**What to do next**', '', ...steps.map((s, i) => `${i + 1}. ${s}`));
    }
  }

  out.push(
    '',
    '---',
    [
      ticket ? `Ticket ${ticket}` : null,
      `${FOOTER_MARK} from the Lain code graph. The prediction comes from this pull request's title and description; it updates this comment when the pull request changes.`,
    ]
      .filter(Boolean)
      .join(' · '),
  );
  return out.join('\n');
}
