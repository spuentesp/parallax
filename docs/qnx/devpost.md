# Devpost submission: Parallax for QNX

Copy each section into the matching Devpost field. `<...>` is filled in at submission.

**Category:** Developer Tooling & Host Tools

## Project name

Parallax for QNX

## Elevator pitch (200 characters)

Change a QNX message struct and know which clients break, in every repository, before you flash the
board. For developers and their coding agents.

## Inspiration

On QNX, processes talk by copying C structs as raw memory. Insert one field in the middle and every
later field moves. A client with the old layout still compiles. If the server checks the message size,
the client fails when it runs. If it doesn't, the client exits with success and the server reads the
wrong value.

That client is often in another repository, and sometimes it has its own copy of the header. The
compiler cannot see the problem, so someone has to remember who talks to whom.

## What it does

Parallax shows a QNX system as a map built from the source code of all its repositories:

- **Who talks to whom.** Each server (`resmgr_attach`, `name_attach`), the path it registers, and
  every place that opens it or sends to it (`open`, `name_open`, `MsgSend`).
- **Message layouts.** The struct each client sends, with its fields in order, and a warning when
  another repository keeps its own copy of it.
- **What a change breaks.** It compares two commits and separates two cases that look the same in a
  diff:
  - Clients that share the server's header. A rebuild fixes them, but the code cannot say which build
    is deployed, so the finding is *Needs investigation*.
  - Clients with their own copy of the struct. A rebuild does not fix them, so the finding is
    *Verified*.
- **What it could not resolve.** Paths built at run time are listed with the reason, not guessed.
- **The same answers for coding agents.** Claude Code, or any MCP client, can ask which send sites
  depend on a struct before it edits it.

On the public repositories behind QNX's Raspberry Pi image, it finds 4 servers and shows that
`hardware-component-samples` keeps its own copy of the GPIO header. If `rpi-gpio` inserts a field into
`rpi_gpio_msg_t`, 6 send sites there break even after a rebuild, until that copy is updated too (this
server checks the size and rejects the old messages). Another 9, in `rpi-gpio`, need only a rebuild. It
also lists 15 QNX calls it could not resolve. The field change is our example; QNX has not made it.

## Checked on QNX 8.0

We compiled our test system with `qcc` from SDP 8.0, booted it on QNX 8.0 in QEMU (x86_64) and
compared the console with the analysis:

| | Lain, from the source | QNX 8.0, running |
|---|---|---|
| Paths | `/dev/sensor`, `/dev/name/local/brake` | The same two |
| Insert `flags`, client with its own struct | Verified break | Sends 7, the server reads 0, exit code 0 |
| Insert `flags`, rebuilt client with the shared header | Fixed by a rebuild | Sends 42, the server reads 42 |

The script and both console logs are in the repository.

## How we built it

- **Lain** (Rust) is the analysis engine. It parses C with tree-sitter, finds the QNX calls, follows
  path constants into headers, links clients to servers across repositories, and reads `mkifs`
  buildfiles for image contents and `waitfor` dependencies.
- **Parallax** (TypeScript, React, Fastify, SQLite) is the web app: map, contract pages and change
  assessments. It gets every fact from Lain over MCP.
- The findings come from the code graph alone. Optionally, a language model (NVIDIA Nemotron on
  Nebius Token Factory) explains them in plain words. It cannot change a finding.
- The code was written with the help of coding agents (Codex and Claude Code).

## Updated during the hackathon

Lain and Parallax existed before November 2, 2026, and Parallax was entered in two earlier
hackathons. Neither had any QNX support. All of the QNX work was done in the submission period:

- **Lain**, [pull request #438](https://github.com/spuentesp/lain/pull/438): QNX call detection,
  namespace rules, linking by directory prefix, message layouts, the `mkifs` buildfile reader, the
  `get_qnx_ipc_map` tool, layout changes in `diff_contracts`, and the test system that runs on
  QNX 8.0.
- **Parallax**, [pull request #34](https://github.com/spuentesp/parallax/pull/34): QNX contract pages,
  QNX findings in assessments and pull request comments, guidance for the assistant, and the
  one-command demo.

## Reviewer guide

The Lain files are on its `dev` branch.

| What to check | Where |
|---|---|
| QNX call patterns | Lain: `src/server/sensors/patterns/frameworks.yaml`, `src/server/sensors/qnx_c.rs` |
| Linking clients to servers | Lain: `src/server/federation/contracts/joiner/qnx.rs` |
| Message layout rules | Lain: `src/server/federation/contracts/qnx_layout.rs` |
| `mkifs` buildfile reader | Lain: `src/server/sensors/qnx_buildfile_sensor.rs` |
| Test system and expected results | Lain: `tests/fixtures/qnx/`, `tests/qnx_ipc_e2e.rs` |
| QNX 8.0 run in QEMU and its console logs | Lain: `tests/fixtures/qnx/qemu/` |
| Rules and limits | Lain: `docs/protocol-coverage.md`, section "QNX message passing" |
| Demo with QNX's Raspberry Pi repositories | Parallax: `packages/api/scripts/qnx-demo.ts` |

## How to test

**Online, nothing to install.** QNX's seven Raspberry Pi repositories are Cluster C on the demo site:
`https://marbled-river-9619.fly.dev/orgs/ws_cluster_c`. It needs the read-only access link given with the entry.
Open **Contracts** and pick `/dev/gpio`.

**The demo.** It needs Node 24.21+, pnpm, git and Rust, and no QNX licence:

```bash
git clone -b dev https://github.com/spuentesp/lain.git
git clone https://github.com/spuentesp/parallax.git
(cd lain && cargo build --release --bin lain)
cd parallax
pnpm install && pnpm build
LAIN_REPO=../lain pnpm demo:qnx
```

It prints links to two workspaces, our test system and QNX's Raspberry Pi repositories, each with one
change already assessed. Open **contracts**, pick `/dev/gpio`, then open **assessment**.

**On QNX 8.0.** It needs SDP 8.0 (the free non-commercial licence is enough) and `qemu-system-x86_64`:

```bash
cd lain
source ~/qnx800/qnxsdp-env.sh
tests/fixtures/qnx/qemu/run.sh /tmp/qnx-out
tests/fixtures/qnx/qemu/run.sh /tmp/qnx-out insert-flags
```

Each run ends with `MATCH` when the running system agrees with the analysis.

**From a coding agent.** The demo prints the address of each engine (`engine http://127.0.0.1:...`).
Add it to an MCP client:

```bash
claude mcp add --transport http lain http://127.0.0.1:9972/mcp
```

## Challenges we ran into

- **Servers that take their path from an option.** QNX's own GPIO server has a default path that an
  option can replace. We use the default and label it as one.
- **One server for a whole directory.** Clients open `/dev/gpio/msg`, but the server registers
  `/dev/gpio`. We link them by prefix, with lower confidence, because the source does not say which
  servers run together.
- **Copied headers.** A struct with the same name in two repositories is not proof that it is the same
  struct. Every send is labelled as using the shared definition, a local copy, or neither.

## Accomplishments that we're proud of

- The wrong value that the analysis predicts is the one QNX 8.0 reads in QEMU.
- It works on QNX's own public repositories, which were not written for it.
- It says what it does not know.

## What we learned

With raw memory messages, "rebuild everything" is not a complete answer. The important question is
which clients have their own copy of the struct.

## What's next

- C++ clients and servers.
- Compiler padding and alignment, which the layout comparison does not calculate yet.
- Warnings for renamed paths and changed message type constants.

## Related tools

- **NeutrinoGuard** builds a static IPC graph inside one repository and covers timing and deadlock
  questions that we do not.
- **QNX-ChangeGuard** reviews changes to SLM configuration.

Parallax is about message contracts between repositories, and works alongside both.

## Built with

QNX SDP 8.0, QEMU, Rust, tree-sitter, TypeScript, React, Fastify, SQLite, Model Context Protocol,
NVIDIA Nemotron, Nebius Token Factory

## Links

- Lain: https://github.com/spuentesp/lain/tree/dev (MIT; the QNX work is on `dev`)
- Parallax: https://github.com/spuentesp/parallax (MIT)
- Video: https://youtu.be/3LLYfd2QI00
