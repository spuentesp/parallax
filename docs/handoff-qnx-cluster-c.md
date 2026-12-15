# Handoff: Cluster C on Fly, and the QNX tools in Parallax

Date: 2026-12-15. For the agent working on Parallax.
Both QNX pull requests are merged: Parallax #34 (`main`, `44586a3`) and Lain #438 (`dev`, `288215c1`).

**Deadline: today 16:00 (GMT-3); the user wants to submit by 15:00.** Part 1 comes first and ships alone.
Part 2 ships only if it is green in time. Do not let it delay Part 1.

| Part | What | Done when |
|---|---|---|
| 1 | Cluster C, the QNX Raspberry Pi repositories, on the Fly demo | A visitor with the read-only link sees the map, contracts and one assessed change |
| 2 | QNX tools: one API, then the MCP server, then a page | An agent asks "what breaks if I change this struct?" and gets the engine's answer |

Read first: `AGENTS.md`, `deploy/fly/README.md`, `packages/api/scripts/qnx-demo.ts` (the local demo Part 1 copies).
Branch from `origin/main`; pull request to `main`; the user merges. Use one pull request per part.

---

## Part 1: Cluster C

### Decisions

- **Workspace:** id `ws_cluster_c`, name `Cluster C: QNX Raspberry Pi Message Passing`. Engine on port **9997**,
  config `/repos/repos-c.yaml`, data in `/lain-data-c` (not under `/data`: the volume would hide it).
- **Contents:** the seven public QNX repositories. The small test fixture stays local-only.
- **Two Lain binaries.** A and B keep the v0.16.3 release, so they do not change for the judges who use them. Only C
  uses the new release, **v0.17.0**, installed as `/usr/local/bin/lain-qnx`. v0.16.3 does not have `get_qnx_ipc_map`.
- **v0.17.0 is not published yet.** The Lain session is testing and releasing it. Start with everything else, and
  check with `gh release view v0.17.0 -R spuentesp/lain`. If it is not there when you are ready to build, ask the user.
- **C must not be able to take A and B down.** `wait_for` in `entrypoint.sh` exits the machine when an engine is not
  ready. Keep that for A and B; for C, log a warning and go on.

### Measured on 2026-12-15 with the real bake steps

Run outside a container, with Lain `dev` at `288215c1` and the image's `LAIN_*` settings:

| Check | Result |
|---|---|
| `lain prewarm` | 15 s, checkpoint published |
| Next start | `federation startup cache hit` |
| `bake-snapshots.mjs` | `ready` in 2 s; the record on disk says `ready` |
| Change below, base and head prepared and compared | 0.6 s |
| Engine C memory | 144 MB, peak 189 MB (the Fly machine has about 6.5 GB available) |
| Disk | 102 MB of repositories, 34 MB of index |

Not tested: the container build, and all three engines together.

### Files to change

1. **`Dockerfile.fly`**: download the v0.17.0 archive the same way as v0.16.3, checking its SHA-256 from the release's
   `SHA256SUMS`.
   - Copy its `lain` to `/usr/local/bin/lain-qnx`, copy `repos-c.yaml`, and add
     `CLUSTER_C_LAIN_URL=http://127.0.0.1:9997/mcp`.
   - Check that `lain-qnx schema dump` contains `get_qnx_ipc_map`, and that the binary starts in the image (glibc 2.39).
   - For local work before the release, use `/data/agents/orca/lain/target/release/lain`. It runs on this computer but
     not in the image, because it needs glibc 2.43.
2. **`deploy/fly/clone-repos.sh`**: `fetch` only knows `github.com/NVIDIA`. Add a version that takes a URL:

   | Repo id | URL | Commit |
   |---|---|---|
   | `rpi-gpio` | `https://gitlab.com/qnx/projects/rpi-gpio.git` | `880d66fe20a3111e32a86eb8339e79bc43abbf36` |
   | `rpi-mailbox` | `https://gitlab.com/qnx/projects/rpi-mailbox.git` | `dd9ed5928da2553f43350136244b38ba3857f95d` |
   | `rpi-thermal` | `https://gitlab.com/qnx/projects/rpi-thermal.git` | `20fee0c8111da21f638daaff30e0dcb48616ae40` |
   | `simple-terminal` | `https://gitlab.com/qnx/projects/simple-terminal.git` | `8d92de066f7420e062df174e885271387e374af6` |
   | `trilobot` | `https://gitlab.com/qnx/projects/trilobot.git` | `7585f5b84872814e229019a593c380a1fa5044eb` |
   | `hardware-component-samples` | `https://gitlab.com/qnx/projects/hardware-component-samples.git` | `6276447fac3bb2d251e2690ab627037b1990e509` |
   | `raspberry-pi-4-qnx-8.0` | `https://gitlab.com/qnx/custom-target-image-builds/raspberry-pi-4-qnx-8.0.git` | `b6f3b35966ef26dcb9c601ce948218b3adcda877` |

   Then create the demo change in `rpi-gpio`. With these exact values, every build gives the same commit,
   **`213c46c527fce6567ea6dbee45b6ff0fe28b0b66`** (made twice here). Make the script fail if it differs, because the
   stored assessment points at it.

   ```sh
   cd /repos/rpi-gpio
   git checkout -q -b parallax-demo-add-flags
   # insert "    unsigned        flags;" on the line before "    unsigned        gpio;" (line 122)
   sed -i '122i\    unsigned        flags;' resmgr/public/sys/rpi_gpio.h
   GIT_AUTHOR_DATE='2026-12-15T00:00:00Z' GIT_COMMITTER_DATE='2026-12-15T00:00:00Z' \
     git -c user.name='QNX demo' -c user.email=demo@localhost -c commit.gpgsign=false \
     commit -qam 'Add flags to rpi_gpio_msg_t'
   test "$(git rev-parse HEAD)" = 213c46c527fce6567ea6dbee45b6ff0fe28b0b66
   git checkout -q --detach 880d66fe20a3111e32a86eb8339e79bc43abbf36
   ```

3. **`deploy/fly/repos-c.yaml`**: same shape as `repos-b.yaml`, with one repo and one service per row above, and no
   `provides` or `host_aliases`. A service name allows no dots: use `raspberry-pi-4-qnx-8-0` for repo
   `raspberry-pi-4-qnx-8.0`.
4. **`deploy/fly/bake.sh`** and **`deploy/fly/entrypoint.sh`**: the functions call `lain` by name. Pass the binary as an
   argument, then add C (`lain-qnx`, `repos-c.yaml`, 9997).
5. **`packages/api/scripts/seed-nvidia-demo.ts`**: add the workspace. **It deletes every workspace that is not in its
   list at each boot**, so adding C through the API does not last. `gh()` builds NVIDIA GitHub URLs; C needs the
   GitLab ones.
6. **`deploy/fly/README.md`, `fly.toml`, README**: they say "the two NVIDIA clusters". Leave
   `PARALLAX_REQUEST_ALLOWLIST` alone: it takes GitHub pull requests, and these repositories are on GitLab.

### Check the image before pushing it

Run it locally with podman on a free port, with an empty `/data` and throwaway `PARALLAX_TOKENS`.

- [ ] The log has three `startup cache hit` lines, and all three engines are ready.
- [ ] A and B open as before: same services and endpoint counts as the live site.
- [ ] C has 4 paths: `/dev/gpio` (26 client sites), `/dev/mailbox` (6), `/dev/thermal` (1), `/dev/thermal_ext` (0); and
      15 unresolved calls.
- [ ] The assessment below gives two findings for `rpi_gpio_msg_t`: `LayoutChanged` with 9 sites in `rpi-gpio`, and
      `DefinitionMismatch` with 6 sites in `hardware-component-samples`.
- [ ] Its coverage says **incomplete**. That is correct; do not "fix" it.
- [ ] Stop engine C: A and B keep working. Start the image with a broken `repos-c.yaml`: A and B still come up.

```http
POST /api/assessments      (needs a token with the write scope)
{"orgId":"ws_cluster_c","repo":"rpi-gpio",
 "base":"880d66fe20a3111e32a86eb8339e79bc43abbf36",
 "head":"213c46c527fce6567ea6dbee45b6ff0fe28b0b66"}
```

### Deploy

The user asked for this deployment. Commands are in `deploy/fly/README.md`; build locally, because the Fly builder is
too small. Before you start, write down the current image so you can go back:
`registry.fly.io/marbled-river-9619:deployment-20261130-explanations` (v36).

- The site is down for about a minute during the deploy. Tell the user just before.
- **Do not change `PARALLAX_TOKENS`.** Existing shared links depend on it.
- Afterwards, create the assessment **once** on the live site. It stays on the `/data` volume. It needs the write
  token: ask the user to run the request, and never print or commit the token.
- With the **read-only** link, open C's map, contracts, `/dev/gpio` and the assessment, then A and B.
- If A or B is worse than before, roll back first and investigate later.

Give the user the final links, without the token, for Devpost. Add them to `docs/qnx/devpost.md` under "How to test".

---

## Part 2: QNX tools in Parallax

### The problem

The engine knows the answers, but Parallax shows them in only three places: one contract's page, an assessment, and
the assistant. Today:

- **The Parallax MCP server has no QNX tool.** A coding agent must connect to Lain directly, which the Fly demo does
  not expose.
- **An assessment needs a commit.** The useful moment is *before* the edit: "I am about to change this struct. Who
  breaks?"
- **There is no page for the whole system.** You see one path at a time.

### Design: one answer, three ways to read it

```
Lain get_qnx_ipc_map ─► packages/api/src/qnx/ ─► GET /api/workspaces/:id/qnx/map
                        (no model involved)   └─► GET /api/workspaces/:id/qnx/impact
                              │                        │               │
                          assistant               MCP tools         web page
```

Move `summarizeQnxMap` and `describeQnxMap` from `agent/qnx-map.ts` to the new module. Do not write the grouping a second
time: if the three disagree, nobody can trust any of them.

**API** (scope `read`; use the workspace's own engine with `app.lainClientFor`, as `routes/contract-detail.ts` does)

| Route | Query | Answer |
|---|---|---|
| `GET …/qnx/map` | `path_prefix?`, `struct?`, `repo?` | Paths, servers, clients, message layouts, startup waits, unresolved calls with their reason |
| `GET …/qnx/impact` | `struct` (required), `path?` | For a layout change to that struct: the groups below |

`impact` answers for **any** layout change, so it needs no commit:

```jsonc
{
  "struct": "rpi_gpio_msg_t",
  "defined_in": "…/rpi_gpio.h",
  "fields": ["…"],                    // in order: the order is the contract
  "rebuild": [],                      // shared header: a rebuild fixes them
  "edit_copy_then_rebuild": [],       // own copy: each site, and the header to edit first
  "definition_unknown": [],
  "unresolved_calls": 15,
  "complete": false                   // false while any call is unresolved
}
```

Each site has repo, file, line and evidence id. A struct can travel on several paths: group by path. An unknown
struct is an explicit "not in the map", not an empty success. An engine without `get_qnx_ipc_map` (A and B) gives a
clear "not supported by this engine", not a 500.

**MCP** (`packages/mcp`, the stdio server that calls the API)

| Tool | Use |
|---|---|
| `parallax_list_workspaces` | The other tools need a workspace id, and nothing lists them today |
| `parallax_qnx_map` | "Who talks to `/dev/gpio`?" |
| `parallax_qnx_impact` | Call it **before** editing a struct sent with `MsgSend`. Say so in the description |

Return the sentences from `describeQnxMap` as text, plus the structured data. Leave the other MCP server
(`packages/api/src/mcp`, HTTP) for later: Fly has it turned off, its tools use the default engine (Cluster A) and not
the workspace's, and it looks as if it supports only one client session. Those need fixing before anyone exposes it.

**Web page** `/orgs/:orgId/qnx`, "Message paths". Show it in the navigation only if the workspace has QNX paths.

- One row per path: server → clients, grouped by repository.
- Each client has a text label, not only a colour: *shared header*, *own copy*, *unknown*.
- Choosing a struct shows the `impact` answer: "9 sites need a rebuild. 6 need their copy edited first."
- Unresolved calls have their own section with the reason. Never hide them.
- A path links to the contract page that already exists.

`QnxHubSchema` drops the engine's `waitfor` and `image` data; add both to show startup order.

### Order, and where to stop

1. Shared module and the two routes. 2. MCP tools. 3. Web page.

If time is short, stop after step 2: it is the part that helps coding agents. Do not put any of this in the Devpost
text or the video until it is merged and deployed.

### Rules for what the tools may say

- The map does not know whether a server checks the message size. An old client is either rejected or misread; never
  say which.
- Never say "safe" or "nothing breaks". Say what was found and how many calls are unresolved.
- *Own copy* means a rebuild alone does not fix it. *Shared header* does not mean it is already rebuilt.
- Binding `prefix` (confidence 0.7) is an inference. Show it as one.
- Only C is read, not C++. All limits: Lain's `docs/protocol-coverage.md`, "QNX message passing".

### Tests

Write each test first and see it fail. Real engine answers are in `packages/api/test/fixtures/lain-qnx-ipc-map.json` and
`lain-diff-qnx.json`; use them instead of inventing data. Cover at least:

- Shared, own-copy and unknown clients land in the right group, and the counts match the map.
- `complete` is false when there is an unresolved call.
- A struct on two paths; an unknown struct; an engine without the tool.
- Each workspace is answered by its own engine, not the default one.
- The API, the MCP tool and the assistant give the same sites for the same question.
- Then, against the real Cluster C: `rpi_gpio_msg_t` gives 9 and 6 sites.

Run the whole suite (`pnpm test`, 2,499 tests on 2026-12-15), typecheck and biome before opening the pull request.

---

## Local copies and leftovers

- The local demo may be running on ports 8090, 9971 and 9972. It belongs to the other session.
- `/data` has limited space. Remove old podman images when you finish; never the `postgres`, `mongo`, `redis` or
  `ollama` ones.
