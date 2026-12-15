#!/usr/bin/env bash
# Fly entrypoint: Lain first (the API refuses to boot without A and B; C is best-effort so it cannot
# take A and B down), then seed the three workspaces, then the API.
set -euo pipefail
# An engine that dies (the kernel kills it when an analysis of a new commit runs the machine out of
# memory) comes back by itself: restore from the baked checkpoint takes about a minute, the snapshots
# already built stay on disk. Without this the dead engine stayed dead, /api/health still said ok,
# and every new analysis failed with "lain call failed: fetch failed" until the machine was restarted.
# A crash loop (five exits within ten seconds each) stops the supervisor instead of spinning.
supervise() { # supervise <bin> <config> <port>
  local bin="$1" cfg="$2" port="$3" quick=0 started code
  while true; do
    started=$(date +%s)
    code=0
    # `|| code=$?` keeps `set -e` from ending the supervisor with the engine.
    "$bin" server --config "/repos/$cfg" --transport http --port "$port" >> "/var/log/lain-$port.log" 2>&1 || code=$?
    echo "[supervisor] $bin on :$port exited with status $code at $(date -u +%FT%TZ)" | tee -a "/var/log/lain-$port.log"
    if [ $(( $(date +%s) - started )) -lt 10 ]; then quick=$((quick + 1)); else quick=0; fi
    if [ "$quick" -ge 5 ]; then
      echo "[supervisor] $bin on :$port keeps exiting right after it starts; giving up" | tee -a "/var/log/lain-$port.log"
      return 1
    fi
    sleep 3
  done
}
start_lain() { # start_lain <bin> <config> <port>; prints the supervisor's pid
  supervise "$1" "$2" "$3" > /dev/null &
  echo $!
}
echo "==> lain engines: cluster A on :9999, cluster B on :9998, cluster C on :9997"
PID_A="$(start_lain lain repos-a.yaml 9999)"
PID_B="$(start_lain lain repos-b.yaml 9998)"
PID_C="$(start_lain lain-qnx repos-c.yaml 9997)"

# The API's boot handshake ends with a list_services call; wait until the engine answers it (an engine that
# only accepts connections is still loading its graph). Required engines (A, B) abort boot if they fail;
# optional engines (C) log a warning and continue so they cannot take A and B down.
wait_for() { # wait_for <port> <pid> [required|optional] [timeout_s]
  local port="$1" pid="$2" mode="${3:-required}" timeout="${4:-300}" i body
  for i in $(seq 1 "$timeout"); do
    body="$(curl -s -m 8 -X POST "http://127.0.0.1:$port/mcp" \
      -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
      -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_services","arguments":{"snapshot":"live"}}}' || true)"
    [[ "$body" == *'"result"'* ]] && { echo "    :$port ready after ~${i}s"; return 0; }
    if ! kill -0 "$pid" 2>/dev/null; then
      if [ "$mode" = "optional" ]; then
        echo "WARNING: optional engine on :$port exited; continuing without it:" >&2
        tail -20 "/var/log/lain-$port.log" >&2 || true
        return 0
      fi
      echo "lain on :$port exited:"; tail -20 "/var/log/lain-$port.log"; exit 1
    fi
    sleep 1
  done
  if [ "$mode" = "optional" ]; then
    echo "WARNING: optional engine on :$port not ready in ${timeout}s; continuing without it:" >&2
    tail -20 "/var/log/lain-$port.log" >&2 || true
    return 0
  fi
  echo "lain on :$port not ready in ${timeout}s"; tail -20 "/var/log/lain-$port.log"; exit 1
}
wait_for 9999 "$PID_A" required 300
wait_for 9998 "$PID_B" required 300
wait_for 9997 "$PID_C" optional 120

cd /app
# Optional: build the snapshots of the pinned commits now, while the machine is idle, so that the first
# analysis of a pull request only has to index that pull request. Off by default: it holds about 1 GB
# more and uses CPU for a few minutes after every start.
if [ "${PARALLAX_WARM_SNAPSHOTS:-0}" = "1" ]; then
  echo "==> warming pinned snapshots in the background (PARALLAX_WARM_SNAPSHOTS=1)"
  node deploy/fly/warm-snapshots.mjs /repos/repos-a.yaml http://127.0.0.1:9999/mcp >> /var/log/warm-snapshots.log 2>&1 &
fi

echo "==> seeding workspaces"
pnpm --filter @parallax/api exec tsx scripts/seed-nvidia-demo.ts

echo "==> parallax api on :${PORT:-8080}"
exec pnpm --filter @parallax/api exec tsx src/index.ts
