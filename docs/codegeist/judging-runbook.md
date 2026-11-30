# Codegeist judging runbook

## Check the demo

- Open the **Demo uptime** workflow in GitHub Actions. It runs every 30 minutes; use **Run workflow** for a manual check. A `demo-down` issue means a check failed.
- Check Fly with `fly status -a marbled-river-9619`.
- Check the API with `curl -i https://marbled-river-9619.fly.dev/api/health`. It should return HTTP 200 with `"status":"ok"` and `"lainAdapter":"real"`. The public console is at `https://marbled-river-9619.fly.dev/`.

## Recover the machine

- Restart it with `fly machine restart -a marbled-river-9619`.
- To roll back, follow **Roll back** in [`deploy/fly/README.md`](../../deploy/fly/README.md): list releases with `fly releases -a marbled-river-9619`, then deploy the selected older image. That file lists the available image tags.

## Deploy credentials and tooling

- The Atlassian API tokens `parallax-bitbucket-mirror` and `parallax-forge-cli` expire about **2026-12-05**. Recreate them before any deploy after that date, then revoke them after judging.
- Forge CLI requires Node 24: run `nvm use 24` before using it.

## Bitbucket IP allowlisting

The `one-atlas-bhik` demo workspace re-enables IP allowlisting by itself. If Bitbucket returns **403 “admin must whitelist your IP”**, use **request disabling IP allowlisting** on the blocked page, then confirm the email within 10 minutes. Parallax's own pull request comments are not affected.

## What judges can do

The demo indexes two public NVIDIA code clusters at pinned commits; it does not index judges' repositories. Four pull requests are analysed in advance, and only the synthetic `spuentesp/openshell#2` has a **Verified** finding. Judges can request an analysis of any other pull request of OpenShell, NeMo-Fabric or the three NeMo Agent Toolkit repositories from the Jira panel (**Analyse this pull request**): about 3 minutes for OpenShell, one at a time and at most six per hour. NemoClaw is not on the request allowlist (`PARALLAX_REQUEST_ALLOWLIST`): one NemoClaw snapshot kept engine A busy for over 50 minutes on the shared CPU. Add it back only on a performance CPU. Confluence writes use the caller's permissions, and Bitbucket comments show owners only from Confluence pages on the demo site (synced when the Jira app reads them). External MCP and `rovo:mcp` are Atlassian Preview features; neither Forge app is eligible for “Runs on Atlassian.” See [testing instructions](testing-instructions.md#limits) for the full limits.
