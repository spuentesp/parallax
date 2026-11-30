# Parallax for Atlassian (Codegeist 2026)

Parallax for Atlassian shows what a code change will affect, and who to talk to, inside Jira,
Bitbucket, Confluence, Rovo and MCP clients. The answers come from a code graph of several
repositories, and each dependency says whether the code proves it (deterministic) or a heuristic
found it (inferred).

It has three parts:

- **`parallax-codegeist`**, a Forge app for Jira and Confluence
  ([`packages/forge`](../../packages/forge)): the **Parallax impact** issue panel, the
  **Parallax Architect** Rovo agent, nine tools exposed through `rovo:mcp`, and Confluence pages
  per service whose "Human notes" (owner, criticality) are read back by the panel and the tools.
- **`parallax-bitbucket`**, a Forge app for Bitbucket
  ([`packages/forge-bitbucket`](../../packages/forge-bitbucket)): posts one comment on each pull
  request when it is created and updates it when the pull request changes. It is a separate app
  because Forge apps that span several Atlassian apps support only Jira and Confluence.
- **The Parallax server** ([`packages/api`](../../packages/api), Fastify and SQLite) on one Fly.io
  machine, `marbled-river-9619.fly.dev`, the only outbound domain both apps declare. It runs next to
  two [Lain](https://github.com/spuentesp/lain) code-graph engines, one per demo code cluster
  (public NVIDIA repositories at pinned commits). Setup: [`deploy/fly/README.md`](../../deploy/fly/README.md).

## How it fits together

```
Jira panel · Rovo agent · rovo:mcp tools ─┐  Forge app parallax-codegeist (Jira + Confluence pages)
Bitbucket pull request comment ───────────┤  Forge app parallax-bitbucket
                                          ▼  one declared outbound domain
Parallax server (Fly.io): Fastify API + SQLite, stored pull request analyses
                                          ▼
Lain engines, one per code cluster: index repos, link services by gRPC/HTTP contracts, diff base/head
```

## For judges

| What | Where |
|---|---|
| How to install and test (start here) | [testing-instructions.md](testing-instructions.md) |
| Devpost text | [devpost.md](devpost.md) |
| MCP skill for coding agents (setup and which tool to call) | [`packages/forge/skill/parallax-architecture/SKILL.md`](../../packages/forge/skill/parallax-architecture/SKILL.md) |
| What data leaves Atlassian, and what is stored | [privacy.md](privacy.md) |
| Jira and Confluence app (manifest, tools, panel) | [`packages/forge`](../../packages/forge) |
| Bitbucket app | [`packages/forge-bitbucket`](../../packages/forge-bitbucket) |
| Demo video: script and narration | [video/script.md](video/script.md) |
| Demo video: English captions | [video/captions.en.srt](video/captions.en.srt) |

Check that the server is up before you test:

```
curl https://marbled-river-9619.fly.dev/api/health
```

Limits worth knowing before you start: the demo indexes only the two NVIDIA clusters (not your
repositories), four pull requests are analysed in advance (others of the indexed repositories can be
analysed on request from the Jira panel, except NemoClaw), and `rovo:mcp` and external MCP access
are Atlassian Preview features. The full list is in
[testing-instructions.md](testing-instructions.md#limits-you-should-know).
