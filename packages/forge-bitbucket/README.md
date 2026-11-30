# Parallax for Bitbucket

A Forge app for Bitbucket Cloud. When a pull request is created or updated, it posts one comment
(and keeps it up to date) with:

- **What the pull request changed**: the stored Parallax analysis of its commits (contract changes
  with the engine's proof, methods that could not be compared, code impact, coverage).
- **What the description predicts**: the services and endpoints its title and description name, and
  who depends on them, with each dependency's proof level.
- **Talk to**: the owners written on the affected services' Confluence pages, with the source of
  each owner (see below).
- How the two differ, and what to do next. The Jira key in the branch or title is linked.

It is a separate app from the Jira/Confluence one (`packages/forge`) because Forge apps that span
several Atlassian apps support Jira and Confluence only. It reuses that app's review code
(`reviewCommits` in `packages/forge/src/index.js`) and calls the same Parallax server.

## How a pull request finds its analysis

By commits: `GET /api/assessments?repo=<slug>&head=<sha>&base=<sha>`. The repository matches without
regard to case, and hashes match as prefixes (Bitbucket sends 12 characters). A Bitbucket mirror of
a GitHub repository has the same SHAs, so it finds the analysis made for the GitHub pull request.
Commits that were never analysed get a comment that says so. For allowlisted GitHub repositories,
analysis on request is available from the Jira panel ("Analyse this pull request").

## Where the owners come from

A Bitbucket workspace has no Confluence context, so this app cannot read the "Human notes" table on
each service's Confluence page itself. Instead:

1. The Jira/Confluence app reads those annotations (as the calling user) and sends them to the
   Parallax server: `POST /api/annotations` with a dedicated token whose only scope is `annotate`
   (Forge variable `PARALLAX_ANNOTATE_TOKEN` on `packages/forge`; the read-only `PARALLAX_TOKEN` is
   never widened). Best effort: if the variable is unset or the POST fails, the Jira panel behaves
   exactly as before.
2. The server stores them per organization with the Confluence page URL, the Atlassian site / cloud
   id the app runs on, and the read time (a client-supplied read time is clamped to the server's
   now), and only overwrites a stored row with a strictly newer read. It never invents an owner.
3. This app reads them back while building the comment: `GET /api/annotations?services=...` with its
   usual read-only `PARALLAX_TOKEN`, and `reviewCommits` merges them into the prediction. The comment
   then has a **Talk to** section naming each owner, e.g.
   `- **Platform team** (owns nemoclaw, high criticality) — owner written on the service's Confluence page.`
   (linked to the page when the URL is known).

## Pull request action and merge check

The pull request **•••** menu includes **Refresh Parallax review**, which fetches the current pull
request, reruns the commit review immediately, and creates or updates the same Parallax comment.
The **Parallax: no proven breaking change** merge check fails only when the stored analysis contains
a `Verified` `Breaking` finding with at least one proven consumer. Missing analysis passes with an
explicit message, so an unindexed pull request is never blocked for lack of data.
It runs when code is pushed to the pull request and when someone presses **Merge**, so a pull
request analysed before the check was enabled is still checked.

The manifest already has the required `read:pullrequest:bitbucket` scope. These modules add no new
scopes. Forge custom merge checks must be enabled by a workspace admin and configured for a
repository. Recommended checks can run on all plans; requiring a check to block merges requires
Bitbucket Cloud Premium.

## Limits

- A Bitbucket install has no Jira or Confluence context: the prediction comes from the pull request's
  own text, and owners are only shown when the Jira/Confluence app has synced them to the server
  (it needs `PARALLAX_ANNOTATE_TOKEN` configured). Until then the comment has no "Talk to" section.
- All Forge installs share one server org (`demo`), so annotations read from any judge's Confluence
  can reach this comment. Each annotation stores the Atlassian site / cloud id the Jira/Confluence
  app runs on (from the Forge context) plus the Confluence page URL. The **Talk to** section shows an
  owner only when its source page URL is on the same site as the configured `JIRA_BASE_URL` (same
  host); owners from any other site, or without a stored page URL, are omitted.
- Forge apps install into shared Bitbucket workspaces, not personal ones.

## Develop

```
nvm use 24
forge deploy -e production
forge install -p bitbucket -s bitbucket.org/<workspace> -e production
forge variables set --encrypt -e production PARALLAX_TOKEN   # read-only token, value on stdin
forge variables set -e production JIRA_BASE_URL https://<site>.atlassian.net
```

To enable owner sync from Confluence, the Jira/Confluence app needs one more variable (see
`packages/forge`): `forge variables set --encrypt -e production PARALLAX_ANNOTATE_TOKEN`, with a
server token whose scopes are `["annotate"]` only.

Before deployment, build the action UI with `pnpm --filter @parallax/forge-bitbucket run build:refresh`.
