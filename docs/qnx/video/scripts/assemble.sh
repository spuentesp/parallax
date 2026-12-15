#!/usr/bin/env bash
# Fit every scene to its narration and join them: docs/qnx/video/out/qnx-demo-1080p.mp4
set -euo pipefail
export VIDEO_DIR; VIDEO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
helpers="$VIDEO_DIR/../../codegeist/video/scripts" out="$VIDEO_DIR/out"
list="$out/concat.txt"; : > "$list"
for n in 0 1 2 3 4 5 6; do
  python3 "$helpers/fit.py" "$n" | head -1
  echo "file '$out/fitted/scene-$n.mp4'" >> "$list"
done
ffmpeg -v error -y -f concat -safe 0 -i "$list" -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -movflags +faststart "$out/qnx-demo-1080p.mp4"
ffprobe -v error -show_entries format=duration -of csv=p=0 "$out/qnx-demo-1080p.mp4"
