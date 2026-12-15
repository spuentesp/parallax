#!/usr/bin/env python3
"""Synthesize one MP3 per scene from docs/qnx/video/script.md's '## Narration' sections.

Supports two backends:
  - TTS_BACKEND=mmx  (default when available): MiniMax speech via `mmx` (`English_expressive_narrator`)
  - TTS_BACKEND=edge (free fallback via `uvx --from edge-tts edge-tts`, voice `en-US-BrianNeural`)

Usage:
  VIDEO_DIR=$PWD/docs/qnx/video python3 docs/qnx/video/scripts/narrate.py [scene numbers...]
  TTS_BACKEND=edge VIDEO_DIR=$PWD/docs/qnx/video python3 docs/qnx/video/scripts/narrate.py
"""
import os
import re
import subprocess
import sys
from pathlib import Path

root = Path(os.environ.get("VIDEO_DIR") or Path(__file__).resolve().parent.parent)
text = (root / "script.md").read_text()
narr = text.split("## Narration", 1)[1].split("## Pipeline", 1)[0]
scenes = {
    int(m.group(1)): " ".join(m.group(2).split())
    for m in re.finditer(r"^### (\d+)\.[^\n]*\n(.*?)(?=^### |\Z)", narr, re.S | re.M)
}
want = [int(a) for a in sys.argv[1:]] or sorted(scenes)
out = root / "out" / "audio"
out.mkdir(parents=True, exist_ok=True)

backend = os.environ.get("TTS_BACKEND", "edge").lower()
mmx_voice = os.environ.get("MMX_VOICE", "English_expressive_narrator")
edge_voice = os.environ.get("EDGE_VOICE", "en-US-BrianNeural")

SPOKEN = [("rovo:mcp", "rovo em-see-pee"), ("MCP", "em-see-pee")]


def spoken(s: str) -> str:
    for written, said in SPOKEN:
        s = s.replace(written, said)
    return s


for n in want:
    dst = out / f"scene-{n}.mp3"
    line = spoken(scenes[n])
    if backend == "mmx":
        subprocess.run(
            [
                "mmx",
                "speech",
                "synthesize",
                "--text",
                line,
                "--voice",
                mmx_voice,
                "--out",
                str(dst),
                "--quiet",
                "--non-interactive",
            ],
            check=True,
        )
    elif backend == "edge":
        subprocess.run(
            [
                "uvx",
                "--from",
                "edge-tts",
                "edge-tts",
                "--voice",
                edge_voice,
                "--text",
                line,
                "--write-media",
                str(dst),
            ],
            check=True,
        )
    else:
        raise SystemExit(f"Unknown TTS_BACKEND={backend!r} (expected 'edge' or 'mmx')")
    dur = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "csv=p=0",
            str(dst),
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    print(f"scene {n}: {dur}s  ({len(scenes[n].split())} words, backend={backend})")
