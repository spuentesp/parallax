<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/logo/banner-dark.png">
    <img src="design/logo/banner-light.png" alt="Parallax — architecture command center" width="100%">
  </picture>
</p>

> Architectural intelligence center built on [lain](https://github.com/spuentesp/lain).
> Submitted to the [Nebius x NVIDIA Global AI Hackathon](https://nebiusglobalaihackathon.devpost.com/) — Coding and Agentic Engineering track.

Parallax turns an organization's multi-repo service topology into a navigable command center. Architects see contracts, consumers, and coverage. AI agents query the same data through an MCP server. PRs are evaluated against a structural baseline with evidence-backed findings.

## What it does

- **Org-wide service map** built on lain's federated code graph (multi-repo, cross-repo blast-radius).
- **PR impact assessment** that compares snapshots base vs. head, with findings classified by the motor (`Verified | NeedsInvestigation | NoKnownImpact`).
- **Investigator powered by NVIDIA Nemotron** (via Nebius Token Factory): tool-calling loop with budget, persists explanations with revision, never promotes the motor's classification.
- **MCP server** for AI agents (Claude Code, Codex, Cursor). Both stdio (local) and HTTP/SSE (remote) transports.
- **Web SPA** served by the same api at `/`.

## Architecture

```
┌─ host (Nebius AI Cloud, production) ────────────────────────────────────┐
│                                                                        │
│  lain (MCP server, port 9999)        ── reads repos, federated graph  │
│     ↑                                                              │   │
│  parallax api (Fastify, port 8080)  ── LainAdapter, AssessmentWorker │   │
│     ├─ MCP HTTP/SSE transport (port 8080/mcp)                        │   │
│     ├─ REST API (/orgs, /assessments, /proposals, /publications)     │   │
│     ├─ Web bundle (/app/*)                                           │   │
│     └─ SQLite (data/parallax.db)                                     │   │
│                                                                        │
│  parallax mcp (stdio entrypoint, optional) — for local agents        │   │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
```

The Nemotron investigator runs as a **Nebius Serverless Job** (bounded: 8 tool calls, 120s).

## Stack

- TypeScript 7.0.2, Node 24.21.0 (LTS), pnpm 12.11.2
- Fastify 5.12.7, Zod 4.6.7, `fastify-type-provider-zod` 7.0.0
- `@modelcontextprotocol/sdk` 1.32.1
- Drizzle 0.45.4, `better-sqlite3` 13.0.3
- Vite 8.3.4, React 19.3.0, React Router 8.4.0, TanStack Query 5.104.2
- Vitest 5.0.4, Biome 2.5.15

## Setup

```bash
nvm use                  # or ensure Node 24.21.0+
corepack enable          # if pnpm is not installed
pnpm install
cp .env.example .env     # fill in PARALLAX_TOKENS, LAIN_URL, NEBIUS_TOKEN
```

## QNX demo (one command, local)

On QNX, processes talk by copying C structs as raw memory, so a field inserted into a message
breaks clients that keep the old layout. They still compile, and unless the server checks the
message size, it reads wrong values with no error. Parallax shows the servers, their
clients in every repository and the message layout, and reports which clients a change breaks. The
analysis is done by [lain](https://github.com/spuentesp/lain/tree/dev#qnx-message-passing), which checks it
against QNX SDP 8.0 in QEMU (x86_64, `qcc`).

You need Node 24.21+, pnpm, git and Rust. No Docker, root, QNX licence or GitHub token.

```bash
git clone -b dev https://github.com/spuentesp/lain.git ../lain
(cd ../lain && cargo build --release --bin lain)
pnpm install && pnpm build
LAIN_REPO=../lain pnpm demo:qnx
```

It prints links to two workspaces, each with one assessed change:

- **QNX fixture:** a sensor server and its clients. `flags` is inserted into `sensor_msg_t`. One
  client needs a rebuild; another keeps its own copy of the struct, and a rebuild does not fix it.
- **QNX Raspberry Pi:** the public repositories behind QNX's Raspberry Pi image, at pinned commits.
  `flags` is inserted into `rpi_gpio_msg_t`. The change is ours and stays on your machine.

Set `NEBIUS_TOKEN` to add the written explanation; the findings do not need it.

## Install on a machine (one command)

`install.sh` puts the whole demo stack on a fresh Ubuntu/Debian box: Docker,
the [lain](https://github.com/spuentesp/lain) **release binary** (v0.16.1,
SHA256-verified; set `LAIN_FROM_SOURCE=1` to build a branch from source
instead; if the binary needs a newer glibc than the machine has, as v0.16.1
does on Ubuntu 22.04, the script builds the same tag from source), the Saleor demo repos, the engine as a service, the HTTPS front end
(Caddy), and a `deploy/.env` with generated tokens.

```bash
sudo ./install.sh --domain demo.example.com --nebius-token ntb_...
```

It prints the admin link and the read-only link when it finishes. `deploy/RUNBOOK.md`
describes the same stack by hand; `parallax-stack {status|logs|restart}` drives
it afterwards.

## Run (dev mode)

```bash
pnpm dev:api             # api on :8080 (stdio MCP by default)
pnpm dev:web             # web on :5173 with Vite dev server proxying /api → :8080
pnpm dev:mcp             # stdio MCP entrypoint
```

The api uses `LAIN_ADAPTER=mock` by default. Use
[Lain v0.16.1](https://github.com/spuentesp/lain/releases/tag/v0.16.1) (the
latest release) for the GraphQL provider and binding fixes, the indexing performance
and startup cache, the live coverage ledger, and the `query_graph` pipeline the Query
page uses. Parallax does not hard-pin the engine's `analyzer_version` string at boot;
only `gate:graphql` does (override with `LAIN_EXPECTED_ANALYZER_VERSION`, for example
when testing a development build). Start its HTTP server with your workspace's
`repos.yaml`; Parallax loads the `contracts` package when the server starts with the
default core profile.

```bash
lain server --config /path/to/repos.yaml --transport http --port 9999
```

The indexing performance patch for v0.11.0 (`patches/lain-0.11.0-indexing-performance.patch`)
is superseded: v0.16.1 includes that work, so no patch is needed. On upgrade the
federation graph schema changes (v4 → v5 in 0.15, v5 → v7 in 0.16): run `lain reindex`
once per data dir (the server refuses the old graph and says so), and re-prepare
snapshots — `diff_contracts` refuses base/head recorded under a different
`analyzer_version` (`analyzer_mismatch`); the assessment worker handles this
automatically by re-preparing snapshots once.

Point Parallax at that server:

```bash
LAIN_ADAPTER=real LAIN_URL=http://localhost:9999/mcp pnpm dev:api
```

Verify the native 0.15 `trace_flow` and `list_service_refs` workflows against that server (read-only, with actual JSON output):

```bash
LAIN_URL=http://localhost:9999/mcp pnpm demo:lain
```

For resource-constrained installs, `install.sh` passes `LAIN_DISABLE_LSP`, `LAIN_LSP_LEAN`, and the per-repo `LAIN_INDEX_TIMEOUT` to the Lain service. `LAIN_INDEX_TIMEOUT_SEC` is only the installer's separate readiness wait. See `docs/lain-tooling-inventory.md` for fidelity tradeoffs and supported route sensors.

## Judging and testing

**Live demo and access.** The demo URL and a read-only access link are in the
"testing instructions" of the Devpost submission. The link looks like
`https://<demo-host>/orgs/ws_cluster_a?token=<read-only-token>`: it signs you in,
removes the token from the address bar, and opens the architecture map of
Cluster A: NVIDIA's [OpenShell](https://github.com/NVIDIA/OpenShell) gRPC gateway with
its consumers [NemoClaw](https://github.com/NVIDIA/NemoClaw) and
[NeMo-Fabric](https://github.com/NVIDIA/NeMo-Fabric). Cluster B (`/orgs/ws_cluster_b`) is the [NeMo Agent Toolkit](https://github.com/NVIDIA/NeMo-Agent-Toolkit)
HTTP stack with its UI and examples. Cluster C (`/orgs/ws_cluster_c`) is QNX's public
Raspberry Pi 8.0 message-passing repositories (`rpi-gpio`, `rpi-mailbox`, `rpi-thermal`,
`simple-terminal`, `trilobot`, `hardware-component-samples`, `raspberry-pi-4-qnx-8.0`). All
three are analysed from public repos at pinned commits. Without the link the app asks for an
access token. The token is **read-only**: you can explore the map and ask
questions, but you cannot rebuild the graph or change workspaces.

**Three-minute tour**

1. **Map.** Repos open into services, services into endpoints, repos into their
   code (files, functions). Nothing is loaded until you open it. *Solid* lines are
   deterministic relationships (proven by the static analysis); *dashed* lines are
   inferred ones, fainter the less sure the engine is. Use the filters to look at
   only one of them, or one contract kind.
2. **Inspector.** Click an endpoint: "Consumed by" lists the services that use it,
   across repos, with how sure the engine is of each link. Click "View source" on
   a function or file.
3. **Ask.** Open *Ask the architecture* and try *"Which services consume the
   OpenShell gRPC gateway, and from which repos?"*. Nemotron (served on Nebius Token
   Factory) investigates with the engine's tools. Every relationship it claims is
   re-checked by the engine; the answer shows how many were verified, and
   *Show on map* jumps to exactly the subgraph the engine backs.
4. **Query and Coverage.** *Query* runs read-only pipelines over the engine's graph with
   the count after each step; *Coverage* shows per repo which analyses ran, what was
   skipped and where the engine is blind, so "no impact" is never claimed over code it
   could not read.
5. **Assess a PR.** *Assessments* shows the impact report of a pull request on
   the other repos that consume what it changes.

**Configuring repositories (no model involved).** In a workspace, the
*Repositories* tab shows each configured repository and whether Lain has it
indexed (`Indexed · <commit>`, `Not reviewed`, or `Not in LAIN`), lists
repositories Lain indexed that the workspace does not have, lets you add and
remove repositories, edit the Lain server, and shows a ready-to-use `repos.yaml`
for Lain. The architecture tree itself is built deterministically from what Lain
indexed. Adding a repository in Parallax does not make Lain index it: add it to
Lain's `repos.yaml` and re-index, then use *Re-check status*.

**What it does and does not claim.** A relationship shown as deterministic is
backed by the analysis; a claim the model makes that the engine cannot confirm is
flagged, never silently kept. The map reflects the repositories configured in the
workspace: it does not know about code that was not indexed, and it has no notion
of team ownership. There is no cross-org "what happened this week" digest yet; PR
impact is assessed one PR at a time.

**Run it yourself.** See [Setup](#setup) and [Run (dev mode)](#run-dev-mode).
The map needs a Lain server with your repositories indexed (see the Lain section
above); `packages/api/scripts/seed-workspaces.ts` seeds the Saleor and Online
Boutique demo workspaces. Set `NEBIUS_TOKEN` to enable the Nemotron investigator;
without it the structural analysis still works and the investigator reports
`failed:no_model_configured`.

## Use of Nemotron and Token Factory

Parallax is built for the **Coding and Agentic Engineering** track. The Nemotron investigator uses:

- **Nemotron 3 Super 120B-A12B** (`nvidia/nemotron-3-super-120b-a12b`) for the supervisor role — decomposition and structured planning.
- **Nemotron 3_5 Lightning** (`nvidia/Nemotron-3_5-Lightning`) for the worker role — many short calls, "execution layer" for always-on, long-running agents.
- **Nemotron 3 Ultra 550B-A55B** (`nvidia/Nemotron-3-Ultra-550b-a55b`) for heavy reasoning when budget allows.

All three are consumed through **Nebius Token Factory** (`NEBIUS_TOKEN` env). The investigator loop respects a hard budget (16 tool calls by default, 120s per query) and persists every explanation with `revision` and `prompt_version` so the work is auditable.

## Project structure

```
parallax/
├─ packages/
│  ├─ shared/   DTOs, schemas, domain types (lain mirror + Parallax types)
│  ├─ api/      Fastify HTTP + MCP HTTP/SSE + LainAdapter + SQLite
│  ├─ mcp/      stdio MCP entrypoint (delegates to api)
│  └─ web/      Vite + React Router 8 SPA
├─ docs/        specs and plans
├─ design/      source design document
└─ .github/     CI
```

Testing follows an anti-reward-hacking protocol: property-based and model-based
tests (`test/prop/`), a held-out composition suite (`test-heldout/`) owned by a
red-team agent, and a mutation gate over each PR diff (run locally, not in CI). See
`docs/testing/red-team-protocol.md`.

## Release checks

Run the local checks with `pnpm test`, `pnpm test:heldout`, `pnpm typecheck`,
`pnpm lint`, and `pnpm build`.

The integration gates use a real Lain server. The contracts fixture needs the
repos and commits listed in `test-repos/contracts-fixture/repos.yaml`:

```bash
lain server --config test-repos/contracts-fixture/repos.yaml --transport http --port 9997
LAIN_URL=http://localhost:9997/mcp DATABASE_PATH=/tmp/parallax-release-g2.db \
  NEMOTRON_WORKER_MODEL=nvidia/nemotron-3-super-120b-a12b pnpm gate:release
```

`gate:release` checks contracts and evidence, persisted assessments and recovery,
code graph expansion (including the 0.11 `edges` and `paths` output), and the
investigator. Its G2 runner recreates `DATABASE_PATH`, so use a disposable DB.
G3 reads `NEBIUS_TOKEN` from the environment or `.env` for live model calls;
without a token it reports that those calls were skipped. Scripted model checks
still run against the real Lain fixture.

The live model gate passed with Nemotron Super as the worker on 2026-10-21.
The default Lightning worker timed out in that run; the command above selects
the tested model without changing the application default.

The GraphQL release gate needs only Git and the release binary. It creates
small committed source repos in a temporary directory, boots Lain with the
core profile, verifies the ambiguity before configuration, applies the advisor's
binding YAML verbatim, and checks the automatic dependency after suppressing
copied providers. It cleans up the servers and temporary repos when it exits.

```bash
LAIN_BIN=/path/to/lain-0.16.1 pnpm gate:graphql   # expects analyzer_version 0.16.1 (override: LAIN_EXPECTED_ANALYZER_VERSION)
```

For Saleor, apply the advisor's `provides_graphql: false` entry to the
`saleor-dashboard` service in the Lain configuration and restart/reindex. Keep
`NEXT_PUBLIC_SALEOR_API_URL` on the `saleor-api` provider. Then run:

```bash
LAIN_URL=http://localhost:9999/mcp pnpm gate:saleor
```

This gate waits for all repos to finish indexing, then checks the provider
catalog, resolved storefront operations, GraphQL binding YAML, and the
`storefront → endpoint → saleor-api` path returned by Parallax. The default
indexing deadline is 15 minutes; set `LAIN_INDEX_TIMEOUT_MS` for a larger
workspace. Other unresolved calls remain visible.

The PR evaluation extension has a read-only listing API. The web picker and
webhook/status automation remain in the
[PR evaluation design](docs/superpowers/specs/2026-10-20-pr-evaluation-design.md).
The status-writing credential and reporting defaults still need a decision
before implementation.

## License

MIT — see `LICENSE`.
