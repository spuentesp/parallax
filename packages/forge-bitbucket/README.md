# Parallax for Bitbucket

A Forge app for Bitbucket Cloud. When a pull request is created or updated, it posts one comment
(and keeps it up to date) with:

- **What the pull request changed**: the stored Parallax analysis of its commits (contract changes
  with the engine's proof, methods that could not be compared, code impact, coverage).
- **What the description predicts**: the services and endpoints its title and description name, and
  who depends on them, with each dependency's proof level.
- How the two differ, and what to do next. The Jira key in the branch or title is linked.

It is a separate app from the Jira/Confluence one (`packages/forge`) because Forge apps that span
several Atlassian apps support Jira and Confluence only. It reuses that app's review code
(`reviewCommits` in `packages/forge/src/index.js`) and calls the same Parallax server.

## How a pull request finds its analysis

By commits: `GET /api/assessments?repo=<slug>&head=<sha>&base=<sha>`. The repository matches without
regard to case, and hashes match as prefixes (Bitbucket sends 12 characters). A Bitbucket mirror of
a GitHub repository has the same SHAs, so it finds the analysis made for the GitHub pull request.
Commits that were never analysed get a comment that says so; analysis on request stays off on the
demo server.

## Pull request action and merge check

The pull request **•••** menu includes **Refresh Parallax review**, which fetches the current pull
request, reruns the commit review immediately, and creates or updates the same Parallax comment.
The **Parallax: no proven breaking change** merge check fails only when the stored analysis contains
a `Verified` `Breaking` finding with at least one proven consumer. Missing analysis passes with an
explicit message, so an unindexed pull request is never blocked for lack of data.

The manifest already has the required `read:pullrequest:bitbucket` scope. These modules add no new
scopes. Forge custom merge checks must be enabled by a workspace admin and configured for a
repository. Recommended checks can run on all plans; requiring a check to block merges requires
Bitbucket Cloud Premium.

## Limits

- A Bitbucket install has no Jira or Confluence context: the prediction comes from the pull request's
  own text, and owners written on Confluence pages are not shown here (the Jira panel shows them).
- Forge apps install into shared Bitbucket workspaces, not personal ones.

## Develop

```
nvm use 24
forge deploy -e production
forge install -p bitbucket -s bitbucket.org/<workspace> -e production
forge variables set --encrypt -e production PARALLAX_TOKEN   # read-only token, value on stdin
forge variables set -e production JIRA_BASE_URL https://<site>.atlassian.net
```

Before deployment, build the action UI with `pnpm --filter @parallax/forge-bitbucket run build:refresh`.
