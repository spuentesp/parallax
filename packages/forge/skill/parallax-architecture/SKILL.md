---
name: parallax-architecture
description: Use the Parallax for Atlassian MCP tools to answer "what breaks if I change X?", review a Jira ticket against its pull request, and write service documentation to Confluence. Use when a task touches a service, endpoint or contract that other repositories may depend on, before changing an interface, or when reviewing a pull request or ticket for blast radius.
---

# Parallax architecture tools

Parallax reads a multi-repository code graph (built by the Lain engine) and answers who depends on
what, with how sure it is. These tools reach it through the Atlassian MCP server, signed in as you,
so Confluence's own permissions apply.

## Setup (once)

```
claude mcp add --transport http parallax https://mcp.atlassian.com/forge/9fe4925c-2d52-4c10-b231-f5bf5a9df465
```

Run `/mcp`, choose `parallax`, sign in, and pick the Atlassian site where the Parallax app is
installed. An admin must have turned on "Expose tools to MCP-compatible apps" for the app.

## Which tool

| You want to know | Call |
|---|---|
| Is the server up? | `parallax-status` |
| Which workspaces exist? | `parallax-list-workspaces` |
| What is in a workspace: services, entry points, who uses what | `parallax-briefing` |
| The node id of a service or endpoint | `parallax-find` |
| What breaks if a service or endpoint changes | `parallax-node-impact` (needs a node id from `parallax-find`) |
| The schema, providers and consumers of one contract | `parallax-contract-detail` |
| What a ticket or change description will touch, before any code | `parallax-expected-impact` |
| How a ticket's pull request compares with what the ticket said | `parallax-ticket-review` (paste the ticket text with the pull request link) |
| A Confluence page for a service | `parallax-publish-service-doc` |

Typical chain for "what breaks if I change X?": `parallax-list-workspaces` → `parallax-find` →
`parallax-node-impact`. For a ticket: `parallax-ticket-review` alone.

## Read the answers honestly

- **Proof levels.** Every consumer edge says how it is known: `deterministic` means the code proves it,
  `inferred` means a heuristic found it and a person should check. Say which is which; never present
  an inferred edge as proven.
- **"Could not be compared"** methods are interface methods the engine has no schema for (streaming
  calls, for instance). They are not evidence of a change. Tell the user to read those diffs.
- **Coverage.** When coverage is incomplete, an empty result does not mean "safe" or "no impact".
  Say what was not checked.
- **Totals versus lists.** Lists are shortened to the busiest entries; totals (for example
  `endpointsUsedTotal`, `consumersTotal`) say how many there really are.
- **Owners.** When a consumer's Confluence page has an owner or criticality written by a person, the
  tools return it. Name them as the people to talk to, and say it comes from Confluence.
- **Analyses.** Only pull requests that Parallax has analysed have a real review; others say "has not
  been analysed yet". Do not guess what such a pull request changed.

## Writing to Confluence

`parallax-publish-service-doc` creates or updates one page per service from the space's
"Parallax Template: Service" page. It only overwrites pages that Parallax created, and it keeps
everything under the "Human notes" heading. Ask before publishing into a space the user did not name.
