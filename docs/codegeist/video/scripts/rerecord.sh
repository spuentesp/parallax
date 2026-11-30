#!/usr/bin/env bash
# Re-record scenes and fit them. Scenes with Atlassian pages need ATL_STATE; scene 6 needs
# PARALLAX_READ_TOKEN. Jira scenes are retried once (a panel left open by a previous take makes the
# app menu fail on the next one).
#   rerecord.sh 1 2 5 6 7
set -uo pipefail
cd "$(dirname "$0")/../../../.."
declare -A rec=([1]=record-hook [2]=record-jira [3]=record-terminal [4]=record-confluence [5]=record-rovo [6]=record-architecture [7]=record-close [8]=record-bitbucket [9]=record-request)
for n in "$@"; do
  for attempt in 1 2 3; do
    if node "docs/codegeist/video/scripts/${rec[$n]}.mjs" > /dev/null 2>&1; then break; fi
    echo "scene $n: attempt $attempt failed"
  done
  python3 docs/codegeist/video/scripts/fit.py "$n" | head -1
done
