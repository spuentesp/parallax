# Devpost submission: Parallax for Atlassian

Copy each section into the matching Devpost field. Links marked `<...>` are filled in at submission.

**Category:** Apps for Software Teams
**Bonus prize:** Best app with Atlassian MCP

## Project name

Parallax for Atlassian

## Elevator pitch (200 characters)

Know what a change will break, and who to talk to, before it ships: blast radius from the real code
graph in Jira, Bitbucket, Confluence, Rovo and your coding agent.

## Inspiration

A ticket says "remove this RPC". Simple, until someone asks who still calls it. In a stack of services
spread across repositories, that answer usually lives in one person's head. The ticket, the pull
request and the documentation all sit in Atlassian, but none of them knows the architecture. We
wanted the architecture to show up where the work happens, and to be honest about how sure it is.

## What it does

Parallax reads a multi-repository code graph and turns it into blast-radius answers inside Atlassian:

- **Jira issue panel.** It predicts what a ticket will touch from its words: services, endpoints, and
  who depends on them, drawn as a graph. A solid green edge is proven by the code; a dashed amber edge
  was inferred and needs a person to check it. When the ticket links a pull request, the panel shows
  that PR's real analysis next to the prediction, with a one-line headline of how they differ (the
  drift), who to talk to, and ranked next steps. If that pull request has not been analysed yet, the
  panel offers **Analyse this pull request** for the indexed repositories.
- **Bitbucket pull request comments.** Parallax for Bitbucket comments every pull request as soon as
  it opens: what its commits really changed (for commits Parallax has analysed; otherwise it says so
  and shows the prediction from the description), what its description predicts, and what to do next,
  with the Jira ticket linked. It keeps that one comment up to date as the pull request changes. It
  names who to talk to, from the owners people wrote on Confluence, and a **Refresh Parallax review**
  action and an optional merge check come with it.
- **Atlassian MCP tools (rovo:mcp).** Nine tools let any MCP client, such as Claude Code, ask the same
  questions: "what breaks if I change openshell-gateway?", "review this ticket against its pull
  request". Every consumer comes with its call sites and a proof level, and with the owner people wrote
  in Confluence. We ship an open-source `skill.md` that teaches an agent when to call each tool and how
  to read the answers honestly.
- **Rovo agent.** Parallax Architect chains the same tools in Rovo chat, so anyone on the team can ask
  in plain language.
- **Two-way Confluence pages.** Parallax publishes one page per service from a template you can edit.
  Generated pages are marked as machine made; everything under "Human notes" (owner, criticality,
  runbook) is kept on every update, and read back into the panel, the tools and the agent.

It never pretends. Methods the engine cannot compare are reported as "could not be compared", not as
changes; incomplete coverage is stated, so "untouched" never reads as "safe"; and a language model
only writes the explanation. Every fact comes from the code graph.

## How we built it

- **Two Forge apps.** `parallax-codegeist` (Jira and Confluence): a Custom UI issue panel, a Rovo agent
  with actions, nine `rovo:mcp` tools, and Confluence pages with content properties and labels.
  `parallax-bitbucket`: a pull request trigger (`avi:bitbucket:created/updated:pullrequest`) that posts
  and updates one comment. It is a second app because Forge apps that span several Atlassian apps
  support only Jira and Confluence. It reuses the first app's review code.
- **Parallax server** (TypeScript, Fastify, SQLite) on one Fly.io machine, the only outbound domain
  both apps declare. It holds the analyses: a pull request's base and head snapshots compared across
  every repository in the workspace, with findings, coverage and code impact.
- **Lain**, the static-analysis engine behind the code graph: it indexes the repositories, links
  services through their gRPC and HTTP contracts, and diffs snapshots. Two engines, one per code
  cluster, run on the same machine; the graph is built into the image, so a restart restores it in
  about a minute.
- **Explanations** are written by NVIDIA Nemotron (through Nebius Token Factory) from the engine's
  findings, and checked against them. The model never decides a fact or a class.
- The demo data is two public NVIDIA code clusters (OpenShell, NemoClaw, NeMo-Fabric; NeMo Agent
  Toolkit), indexed at pinned commits, with a Bitbucket mirror for the pull request demo.
- About 2,400 tests, including a held-out suite and policy gates (state under test must come from the
  real write path; no mocks of our own modules).

## Challenges we ran into

- **Keeping the model honest.** Recording the demo, our own MCP client noticed that a stored AI
  explanation said "9 findings" next to a count of "1 verified, 8 could not be compared". The
  explainer had been given methods the engine could not compare as if they were changes. We fixed
  the input, added a way to regenerate an explanation, and regenerated the affected ones.
- **Counts that disagree with lists.** A service showed "4 consumers" next to a list of 3, because the
  engine also counted a service reading its own interface. The count now comes from the list we draw.
- **Memory on a small machine.** Analysing a new pull request built a snapshot of every repository and
  ran an 8 GB machine out of memory. Baking the snapshot cache into the image and moving to Lain
  0.16.3 brought the peak from about 7 GB to 3 GB.
- **Bitbucket in the same app.** Forge's multi-app support covers Jira and Confluence only, so the
  pull request comments became a second, small app that shares the review code.

## Accomplishments that we're proud of

- A Jira panel, a Bitbucket comment, MCP tools, a Rovo agent and Confluence pages that all give the
  same answer, from the same analysis.
- "How sure are we?" is visible on every edge, and "we could not check this" is said out loud.
- Documentation that stays in sync with the code and keeps what people wrote by hand.

## What we learned

The most useful thing an assistant can do over a codebase is not to answer, but to answer and show
what backs the answer, and to say what it could not check. Our own agent catching our own
inconsistency on camera made that concrete.

## What's next

- Analyse new pull requests faster: on the demo machine a request takes about 3 minutes for OpenShell,
  and the much larger NemoClaw is too slow to offer on request yet.
- Index a team's own repositories from Bitbucket directly.

## Built with

Atlassian Forge, Jira, Confluence, Bitbucket, Rovo, Atlassian MCP (rovo:mcp), Custom UI, React,
TypeScript, Node.js, Fastify, SQLite, Lain (static analysis, code graph), NVIDIA Nemotron, Nebius
Token Factory, Fly.io, Vitest

## How the project meets the technology requirement

Both apps are Forge apps with a Forge manifest and Forge modules: `jira:issuePanel` (Custom UI),
`rovo:agent`, `action`, `rovo:mcp`, Confluence content APIs (app `parallax-codegeist`), and `trigger`
on Bitbucket pull request events (app `parallax-bitbucket`). They integrate Jira, Confluence, Bitbucket
and Rovo.

**Existing work, disclosed.** The Parallax server and the Lain engine existed before the submission
period (October 2026, first shown at the Nebius × NVIDIA hackathon). Everything Atlassian was built
during the period, from November 24: both Forge apps, the Jira panel with prediction and drift, the
Rovo agent and MCP tools, the two-way Confluence pages, the Bitbucket comments, and the server
features they need (lookup by pull request and by commits, consistent explanations, re-explanation).

## Bonus prize write-up: Best app with Atlassian MCP

`parallax-codegeist` exposes nine tools through the Atlassian MCP server with the `rovo:mcp` module:
status, workspaces, briefing, find, node impact, contract detail, expected impact, ticket review and
publish service doc. An MCP client such as Claude Code connects to
`https://mcp.atlassian.com/forge/9fe4925c-2d52-4c10-b231-f5bf5a9df465`, signs in through Atlassian,
and gets blast-radius answers with proof levels and the owners people wrote in Confluence; a coding
agent learns what a change will break before it writes it. We also ship an open-source `skill.md`
(`packages/forge/skill/parallax-architecture/SKILL.md`) that users add to their own agents: which tool
answers which question, and how to read proof levels, "could not be compared" and incomplete coverage
without overclaiming. The video shows a real Claude Code session using the tools.

## Links

- Video: `<YouTube link>`
- Installation link (Jira and Confluence): https://developer.atlassian.com/console/install/9fe4925c-2d52-4c10-b231-f5bf5a9df465?signature=AYABeHxfvwOwIavebhkyncq5Ji0AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBB1bUkIIaumpX%2B9n4Nc%2FMVQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDEsc%2B1pgrLYm2K3ShgIBEIA7c9l1aGevDQdXuGDN1PqKqKLt7VNyPozRqF%2BdTIiDZw9OhdAeMP1LxfbmluApdmc8%2BXhkfXBBDPJdj%2BkAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgE%2F%2FuDd%2BkKcodgWl30gRKagAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMPj4rzSo9MH1bHsLVAgEQgDuoFEVDIFzR%2BYii%2Bwf8UaqBeUIUlzqEPAf9HIx6q3A787fuKKX%2FJ1mFi1ztroKGfTTgqQGyp%2F%2FUiINTkAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEATYkuuHwJAZNYa99w9LHBzQAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwbPtUF5x9b75Wyfl4CARCAO8b2n0wOJYerkbqhC%2F9QDGIVgma%2FLilL7gN7seMEXFmpkNXaxnBF6k4mwchYt%2BXwTW7%2FoxPLPe%2FljvW%2BAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKdtaNOoq1j3SQy%2Fx8e14eb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLQ%2Fa0oNkPsyj5%2FmsiMqtZj0pl3c%2BlETWjt4BFu4Y9KAkgBUtNmJGVJhWgIRI3VNzKvC7%2FT7%2FTwkW7qoXpR6WVbiY4%3D&product=jira&product=confluence
- Installation link (Bitbucket): https://developer.atlassian.com/console/install/57d9d374-ea3b-4e13-8bf0-4f5059800bab?signature=AYABeKhKtJJjVG9VfVk8zDA%2FZ4YAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB6hyUrAZ3HXfRT6H7OQmDlAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDMqWAzu8fWKw%2Bx4SigIBEIA7VlCnfq7I2MSaAnmPHiCIhwg57ynjnBDzTqhbf08C%2Bt7p0Cc%2BR5%2FKv6Jm5B3zdWcUT4jE1A9Zlz%2BfHPkAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGHZACbP5cSmU87iul3SQfzAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMZ%2BL2AEZWRWuUV87RAgEQgDtx9LLy5D1IoSvTNH41g3PFqmsA2l%2BfHtYH%2FPtOEbojIMsL6pJJ4WjDlJx2cyG0E26z%2Bpb2AM%2FLHJInnAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAUDNE2bXNql%2FOW7nXRXNlRwAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxpoFNsnwk4o8ElOWECARCAO7l%2F7GHvqap4fetH8anIxl3tstdK34B7Wm6S6gnIa50qi3E58mn1efFWTTaMNZwIQLje2Of%2Bn8sDuoQlAgAAAAAMAAAQAAAAAAAAAAAAAAAAAA6ZwiXzW6GTh9zBV2nb6JX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJ2Ed8GwSNqNul4R1l5fMaV2hFe6mBFx4D9uGjRuz2gxiZDQES5EdAyswx0wjGE%2BRxhS8QxjDQtsLJFKIXZDZsQuHQ%3D&product=bitbucket
- Testing instructions: https://github.com/spuentesp/parallax/blob/main/docs/codegeist/testing-instructions.md
- Source (MIT): https://github.com/spuentesp/parallax
