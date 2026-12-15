# QNX demo video: script

Length 2:48, hard limit 3:00. Every shot is real output: the local demo (`pnpm demo:qnx`), QNX 8.0 in
QEMU, and Claude Code connected to Lain. No music, no third-party logos.

| # | Scene | Visual |
|---|---|---|
| 0 | What Parallax and Lain are | Slide: the logo, then repositories, Lain, and Parallax |
| 1 | The silent break | Slide: the struct before and after, and what the server reads |
| 2 | QNX's own repositories | Map, then the `/dev/gpio` contract page |
| 3 | A change | The assessment of the fixture: two findings |
| 4 | The proof | Terminal: the fixture on QNX 8.0 in QEMU, before and after the change |
| 5 | An agent asks | Terminal: Claude Code answers through Lain's MCP tools |
| 6 | Close | Title card |

## Narration

### 0. What Parallax and Lain are
This is Parallax for QNX. It turns the source code of all your repositories into one map. It has two
parts, both open source. Lain is the engine. It reads the code, and finds every QNX server, its
clients, and the messages they share. Your coding agents can ask it directly. Parallax is the app. It
shows you that map, and what a change will break. Here is the problem it solves.

### 1. The silent break
On QNX, processes talk by copying C structs as raw memory. Add one field in the middle, and everything
after it moves. Here, a server was rebuilt with a new field, but one client still has its own copy of
the old struct. It compiles. It runs. It exits with success. It sends seven, and the server reads
zero. Nothing reports an error, and that client lives in another repository.

### 2. QNX's own repositories
Lain reads the code of many repositories and links each QNX server to its clients. Parallax shows the
result. These are the public repositories behind the QNX Raspberry Pi image. This is the GPIO server:
the path it registers, its messages with their fields in the real order, and every place that sends to
it. And a warning: a second repository keeps its own copy of the header, so a change here never
reaches it.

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
A coding agent can ask the same engine before it writes the change. This is Claude Code, on the GPIO
message from QNX's repositories. It answers: fifteen send sites break. A rebuild fixes nine. The other
six use their own copy of the header, and it says which file to edit first.

### 6. Close
Paths built at run time are listed as unresolved, with the reason, never guessed. Lain and Parallax
are open source. Know which client breaks, before you flash the board.

## Pipeline

Media goes to `out/` (not committed). The helpers are the ones in `docs/codegeist/video/scripts`.

```bash
export VIDEO_DIR=$PWD/docs/qnx/video
python3 docs/codegeist/video/scripts/narrate.py           # voice, needs `mmx auth login`
# scene 0 was voiced with Kokoro (kokoro-onnx, voice af_heart): the MiniMax quota had run out
node docs/qnx/video/scripts/record.mjs                    # scenes 0, 1, 2, 3, 6; needs DEMO_LOG
PLAYER=... IDLE=5 node docs/qnx/video/scripts/record-terminal.mjs 4 scene-4.cast
PLAYER=... HOLD=9 node docs/qnx/video/scripts/record-terminal.mjs 5 scene-5.cast
docs/qnx/video/scripts/assemble.sh                        # fit each scene to its voice, then join
```
