# QNX demo video: script

Target 2:30, hard limit 3:00. Every shot is real output: Parallax on QNX's Raspberry Pi repositories,
QNX 8.0 in QEMU, and a coding agent connected over MCP. No music, no third-party logos.

| # | Scene | Visual |
|---|---|---|
| 1 | The silent break | Slide: the struct before and after, and what the server reads |
| 2 | Message paths, pre-edit impact, and versionable contracts | `/orgs/ws_cluster_c/qnx`: Message paths, `rpi_gpio_msg_t` pre-edit impact, Export JSON / Mermaid, and `/dev/gpio` contract detail |
| 3 | A change | The assessment of a struct change: `LayoutChanged` (shared header) vs `DefinitionMismatch` (own copy) |
| 4 | The proof | Terminal: the fixture on QNX 8.0 in QEMU, before and after the change |
| 5 | An agent asks | Terminal: coding agent queries MCP before editing `rpi_gpio_msg_t` |
| 6 | Close | Title card |

## Narration

### 1. The silent break
On QNX, processes talk by copying C structs as raw memory. Add one field in the middle, and everything
after it moves. Here, a server was rebuilt with a new field, but one client still has its own copy of
the old struct. It compiles. It runs. It exits with success. It sends seven, and the server reads
zero. Nothing reports an error, and that client lives in another repository.

### 2. Message paths, pre-edit impact, and versionable contracts
Lain reads the C code and buildfiles of all seven public Raspberry Pi QNX repositories, and Parallax
shows every message path in one place: servers, clients grouped by repository, startup waitfor order,
and explicit labels for shared headers, own copies, and inferred prefix bindings. Before anyone edits
a line, clicking a struct shows the blast radius: nine send sites need a rebuild, and six need their
own copied header edited first. You can also export a deterministic JSON contract snapshot with layout
hashes to track and diff across releases, or copy a Mermaid diagram straight into your docs.

### 3. A change
Now, a change in our small test system: a flags field, added to the sensor message. Parallax compares
before and after, across all five repositories. Two clients are affected, in different ways. The brake
client uses the shared header, so a rebuild fixes it. It needs investigation, because the code can't
say which build is deployed. The telemetry client keeps its own copy. A rebuild does not help, so that
one is verified.

### 4. The proof
Is that true? We compiled the same code with the QNX compiler, and booted it on QNX 8 in QEMU. The
paths on the running system are the two that Lain found in the source. Then we boot it again with the
new field. The telemetry client sends seven, and the server reads zero. The brake client still works.
Both answers match.

### 5. An agent asks
A coding agent can ask the same engine over MCP before it writes the change. This is Claude Code, on
the GPIO message from QNX's repositories. It answers: fifteen send sites are affected. A rebuild fixes
nine. The other six use their own copy of the header, and it says which file to edit first.

### 6. Close
Paths built at run time are listed as unresolved, with the reason, never guessed. Lain and Parallax
are open source. Know which client breaks, before you flash the board.

## Pipeline

Media goes to `out/` (not committed). The helpers are the ones in `docs/codegeist/video/scripts`.

```bash
export VIDEO_DIR=$PWD/docs/qnx/video
export CHROMIUM=/usr/bin/chromium
python3 docs/qnx/video/scripts/narrate.py                               # voice (default edge-tts; or TTS_BACKEND=mmx)
# Record scenes 1, 2, 3, 6 against live Fly or local preview:
BASE_URL=https://marbled-river-9619.fly.dev TOKEN=<read-only-token> \
  ASSESSMENT_URL=<assessment-url> node docs/qnx/video/scripts/record.mjs
# Or against local `pnpm demo:qnx`:
# DEMO_LOG=/path/demo.log node docs/qnx/video/scripts/record.mjs
PLAYER=... IDLE=5 node docs/qnx/video/scripts/record-terminal.mjs 4 scene-4.cast
PLAYER=... HOLD=9 node docs/qnx/video/scripts/record-terminal.mjs 5 scene-5.cast
docs/qnx/video/scripts/assemble.sh                                      # fit each scene to its voice, then join
```
