#!/usr/bin/env python3
"""Build and check the demo video's English captions (SubRip, for YouTube).

Timings come from a word-level transcript of the final video's audio; words come from the
"## Narration" part of script.md, in the order the scenes play. The two are aligned word by word,
so a transcription error ("list sandbox templates") is replaced by the script's exact wording
("ListSandboxTemplates") while keeping the audio's timing.

  # 1. transcript of the final video (temp dir outside the repo, media is never committed)
  ffmpeg -i out/parallax-codegeist-1080p.mp4 -vn -ac 1 -ar 16000 /tmp/cap/final.mp3
  mmx speech transcribe --file /tmp/cap/final.mp3 --language en --timestamp-level word \\
      --response-format verbose_json --out /tmp/cap/words.json      # or --response-format srt
  # 2. build, then check
  captions.py build --transcript /tmp/cap/words.json --out captions.en.srt
  captions.py check captions.en.srt --script script.md

Caption rules (checked by `check`): numbered 1..n, times increasing and not overlapping, each caption
1 to 6 seconds, at most 2 lines of at most 42 characters. With --script, `check` also verifies that the
captions say exactly the narration, word for word.
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_SCRIPT = HERE.parent / "script.md"
DEFAULT_ORDER = "1,2,9,8,3,4,5,6,7"  # playing order, see assemble.sh

MAX_LINE = 42
MAX_LINES = 2
MIN_DUR = 1.0
MAX_DUR = 6.0
TAIL = 0.25  # how long a caption stays up after its last word, when there is room


@dataclass
class Word:
    text: str
    start: float
    end: float


@dataclass
class Cue:
    start: float
    end: float
    lines: list[str]


# ---------------------------------------------------------------- script and transcript


def narration_words(script: Path, order: list[str]) -> list[str]:
    """The narration's words (with their punctuation) in playing order."""
    text = script.read_text(encoding="utf-8")
    m = re.search(r"^## Narration\s*$(.*?)(?=^## |\Z)", text, re.M | re.S)
    if not m:
        sys.exit(f"{script}: no '## Narration' section")
    scenes: dict[str, str] = {}
    for block in re.split(r"^### ", m.group(1), flags=re.M)[1:]:
        head, _, body = block.partition("\n")
        num = head.split(".")[0].strip()
        scenes[num] = re.sub(r"[*`_]", "", body)
    missing = [n for n in order if n not in scenes]
    if missing:
        sys.exit(f"{script}: narration has no scene {', '.join(missing)}")
    return [w for n in order for w in scenes[n].split()]


def _ts(s: str) -> float:
    h, m, rest = s.strip().split(":")
    sec, ms = rest.replace(".", ",").split(",")
    return int(h) * 3600 + int(m) * 60 + int(sec) + int(ms) / 1000


def transcript_words(path: Path) -> list[Word]:
    """Words with times from an `mmx speech transcribe` result: verbose_json or SRT.
    A segment or cue with several words has its span shared out by word length."""
    raw = path.read_text(encoding="utf-8")
    spans: list[tuple[float, float, str]] = []
    if raw.lstrip().startswith("{"):
        for seg in json.loads(raw)["segments"]:
            spans.append((float(seg["start"]), float(seg["end"]), seg["text"]))
    else:
        for block in re.split(r"\n\s*\n", raw.strip()):
            lines = block.strip().splitlines()
            if len(lines) >= 2 and "-->" in lines[1]:
                a, b = lines[1].split("-->")
                spans.append((_ts(a), _ts(b), " ".join(lines[2:])))
    words: list[Word] = []
    for start, end, text in spans:
        parts = text.split()
        if parts:
            words.extend(_spread(parts, start, end))
    return words


def _spread(parts: list[str], start: float, end: float) -> list[Word]:
    """Share [start, end] among parts in proportion to their length."""
    total = sum(len(p) for p in parts) or 1
    out, t = [], start
    for p in parts:
        d = (end - start) * len(p) / total
        out.append(Word(p, t, t + d))
        t += d
    return out


def norm(word: str) -> str:
    return re.sub(r"[^a-z0-9]", "", word.lower())


# ---------------------------------------------------------------- alignment


def align(script: list[str], heard: list[Word]) -> list[Word]:
    """Give every script word a time, taken from the transcript words it matches.
    Matching runs on letters and digits only, so "ListSandboxTemplates" matches the
    joined "list sandbox templates". Unmatched script words share the gap between neighbours."""
    a = [norm(w) for w in script]
    b = [norm(w.text) for w in heard]
    timed: list[Word | None] = [None] * len(script)
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                h = heard[j1 + k]
                timed[i1 + k] = Word(script[i1 + k], h.start, h.end)
        elif tag == "replace":
            start, end = heard[j1].start, heard[j2 - 1].end
            for k, w in enumerate(_spread(script[i1:i2], start, end)):
                timed[i1 + k] = w
        # "delete" (script words never heard) are filled below; "insert" (extra heard words) dropped
    i = 0
    while i < len(timed):
        if timed[i] is not None:
            i += 1
            continue
        j = i
        while j < len(timed) and timed[j] is None:
            j += 1
        lo = timed[i - 1].end if i > 0 else 0.0
        hi = timed[j].start if j < len(timed) else lo + 0.4 * (j - i)
        for k, w in enumerate(_spread(script[i:j], lo, max(hi, lo + 0.1))):
            timed[i + k] = w
        i = j
    return [w for w in timed if w is not None]


# ---------------------------------------------------------------- captions


def wrap(words: list[str]) -> list[str] | None:
    """Fit words on at most two lines of MAX_LINE characters: balanced, broken after punctuation
    where possible, and not after a word like 'the'."""
    one = " ".join(words)
    if len(one) <= MAX_LINE:
        return [one]
    best = None
    for k in range(1, len(words)):
        top, bottom = " ".join(words[:k]), " ".join(words[k:])
        if len(top) <= MAX_LINE and len(bottom) <= MAX_LINE:
            score = abs(len(top) - len(bottom))
            score += -12 if top[-1] in ",;:.?!" else 0
            score += 15 if norm(words[k - 1]) in WEAK_END else 0
            if best is None or score < best[0]:
                best = (score, [top, bottom])
    return best[1] if best else None


# Words a caption should not end on: they belong with what follows.
WEAK_END = set("a an the of to in on at by for from with and or but as that its our their his her "
               "is are was be what who how when one two".split())


def fits(run: list[Word]) -> bool:
    return wrap([w.text for w in run]) is not None and run[-1].end - run[0].start <= MAX_DUR - TAIL


def split_sentence(run: list[Word]) -> list[list[Word]]:
    """Split one sentence into the fewest captions that fit, preferring cuts after punctuation
    and never leaving a caption on a word like 'the' or 'our'."""
    n = len(run)
    best: list[tuple[float, int] | None] = [None] * (n + 1)  # best[i]: (cost, start of last chunk)
    best[0] = (0.0, 0)
    for i in range(1, n + 1):
        for j in range(i - 1, -1, -1):
            chunk = run[j:i]
            if not fits(chunk):
                break
            if best[j] is None:
                continue
            last = chunk[-1].text
            cost = 3.0  # each caption
            if i < n:
                cost += 0 if last[-1] in ",;:.?!" else 6
                cost += 8 if norm(last) in WEAK_END else 0
            if len(chunk) == 1 and n > 1:
                cost += 8  # orphan word
            if chunk[-1].end - chunk[0].start < MIN_DUR:
                cost += 20  # too short to read
            total = best[j][0] + cost
            if best[i] is None or total < best[i][0]:
                best[i] = (total, j)
    if best[n] is None:  # a single word too long for a line: show it alone
        return [[w] for w in run]
    chunks, i = [], n
    while i > 0:
        j = best[i][1]
        chunks.append(run[j:i])
        i = j
    return chunks[::-1]


def group(words: list[Word]) -> list[list[Word]]:
    """Cut the timed words into captions: one per sentence, a short sentence joined to the next
    when both fit together, a long one split at its clause boundaries."""
    sentences: list[list[Word]] = []
    cur: list[Word] = []
    for w in words:
        cur.append(w)
        if w.text[-1] in ".?!":
            sentences.append(cur)
            cur = []
    if cur:
        sentences.append(cur)
    merged: list[list[Word]] = []
    for s in sentences:
        prev = merged[-1] if merged else None
        if prev and prev[-1].end - prev[0].start < 1.5 and fits(prev + s):
            merged[-1] = prev + s
        else:
            merged.append(s)
    return [chunk for s in merged for chunk in split_sentence(s)]


def build(words: list[Word]) -> list[Cue]:
    runs = group(words)
    cues: list[Cue] = []
    for i, run in enumerate(runs):
        nxt = runs[i + 1][0].start if i + 1 < len(runs) else run[-1].end + 2 * MIN_DUR
        start = run[0].start
        if cues and start < cues[-1].end:
            start = cues[-1].end
        end = min(max(run[-1].end + TAIL, start + MIN_DUR), nxt, start + MAX_DUR)
        lines = wrap([w.text for w in run])
        assert lines is not None
        cues.append(Cue(start, end, lines))
    return cues


def fmt(t: float) -> str:
    ms = round(t * 1000)
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def to_srt(cues: list[Cue]) -> str:
    return "\n".join(f"{i}\n{fmt(c.start)} --> {fmt(c.end)}\n" + "\n".join(c.lines) + "\n"
                     for i, c in enumerate(cues, 1))


# ---------------------------------------------------------------- check


def check(srt: Path, script: Path | None, order: list[str]) -> list[str]:
    """Return every rule the SRT breaks (empty when valid)."""
    errors: list[str] = []
    blocks = [b for b in re.split(r"\n\s*\n", srt.read_text(encoding="utf-8").strip()) if b.strip()]
    if not blocks:
        return [f"{srt}: no captions"]
    prev_end = -1.0
    said: list[str] = []
    for i, block in enumerate(blocks, 1):
        lines = block.splitlines()
        where = f"caption {i}"
        if lines[0].strip() != str(i):
            errors.append(f"{where}: numbered {lines[0].strip()!r}, expected {i}")
        m = re.fullmatch(r"(\d\d:\d\d:\d\d,\d{3}) --> (\d\d:\d\d:\d\d,\d{3})", lines[1].strip()) if len(lines) > 1 else None
        if not m:
            errors.append(f"{where}: bad time line")
            continue
        a, b = _ts(m.group(1)), _ts(m.group(2))
        if a < prev_end:
            errors.append(f"{where}: starts at {m.group(1)}, before the previous caption ends")
        if not MIN_DUR - 1e-6 <= b - a <= MAX_DUR + 1e-6:
            errors.append(f"{where}: lasts {b - a:.3f}s, must be {MIN_DUR:g} to {MAX_DUR:g}s")
        prev_end = b
        text = lines[2:]
        if not 1 <= len(text) <= MAX_LINES:
            errors.append(f"{where}: {len(text)} lines, must be 1 to {MAX_LINES}")
        for line in text:
            if not line.strip():
                errors.append(f"{where}: empty line")
            if len(line) > MAX_LINE:
                errors.append(f"{where}: line has {len(line)} characters (max {MAX_LINE}): {line!r}")
        said.extend(" ".join(text).split())
    if script is not None:
        want = narration_words(script, order)
        if said != want:
            sm = difflib.SequenceMatcher(None, said, want, autojunk=False)
            for tag, i1, i2, j1, j2 in sm.get_opcodes():
                if tag != "equal":
                    errors.append(f"wording differs from the script: {' '.join(said[i1:i2])!r} "
                                  f"vs {' '.join(want[j1:j2])!r}")
    return errors


# ---------------------------------------------------------------- CLI


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build", help="write the SRT from a transcript and the script")
    b.add_argument("--transcript", type=Path, required=True, help="mmx verbose_json or word-level SRT")
    b.add_argument("--script", type=Path, default=DEFAULT_SCRIPT)
    b.add_argument("--order", default=DEFAULT_ORDER, help="scene playing order")
    b.add_argument("--out", type=Path, required=True)
    c = sub.add_parser("check", help="validate an SRT (exit 1 on any problem)")
    c.add_argument("srt", type=Path)
    c.add_argument("--script", type=Path, help="also require the script's exact wording")
    c.add_argument("--order", default=DEFAULT_ORDER)
    args = ap.parse_args()
    order = args.order.split(",")

    if args.cmd == "build":
        words = align(narration_words(args.script, order), transcript_words(args.transcript))
        cues = build(words)
        args.out.write_text(to_srt(cues), encoding="utf-8")
        print(f"{args.out}: {len(cues)} captions, {fmt(cues[0].start)} to {fmt(cues[-1].end)}")
        args = argparse.Namespace(srt=args.out, script=args.script)
    errors = check(args.srt, args.script, order)
    for e in errors:
        print(e, file=sys.stderr)
    if errors:
        sys.exit(1)
    print(f"{args.srt}: valid")


if __name__ == "__main__":
    main()
