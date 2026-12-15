#!/bin/sh
# Clone the six NVIDIA repos and seven QNX Raspberry Pi repos at pinned commits into /repos (used by Dockerfile.fly).
set -eu
mkdir -p /repos && cd /repos
export GIT_LFS_SKIP_SMUDGE=1
fetch_url() { # fetch_url <name> <url> <sha>
  git init -q "$1" && cd "$1"
  git remote add origin "$2"
  git fetch -q --depth 1 origin "$3"
  git checkout -q FETCH_HEAD
  rm -rf .git/objects/pack/*.keep
  cd ..
  echo "cloned $1 @ $3"
}
fetch() { # fetch <name> <sha>
  fetch_url "$1" "https://github.com/NVIDIA/$1.git" "$2"
}
fetch OpenShell                    d4e32263eb4554c46c5bae702acada2f4af03eb0
fetch NemoClaw                     37f1e4cb9942a3dc05c0c76995f86624261bc7b1
fetch NeMo-Fabric                  4fdf65a4b4c96024327501ae28243f2d206e7ec7
fetch NeMo-Agent-Toolkit           3ec11d6f733f53ab0a0c3e7b3a7a3bb7cbf70db8
fetch NeMo-Agent-Toolkit-UI        41cb8cf843091a24bd06d0a5f844a3cb824049d8
fetch NeMo-Agent-Toolkit-Examples  eadbb7573b9ba12c01a9df85c601a32a886d7b25

# Cluster C: QNX Raspberry Pi public repositories.
fetch_url rpi-gpio                   https://gitlab.com/qnx/projects/rpi-gpio.git                                   880d66fe20a3111e32a86eb8339e79bc43abbf36
fetch_url rpi-mailbox                https://gitlab.com/qnx/projects/rpi-mailbox.git                                dd9ed5928da2553f43350136244b38ba3857f95d
fetch_url rpi-thermal                https://gitlab.com/qnx/projects/rpi-thermal.git                                20fee0c8111da21f638daaff30e0dcb48616ae40
fetch_url simple-terminal            https://gitlab.com/qnx/projects/simple-terminal.git                            8d92de066f7420e062df174e885271387e374af6
fetch_url trilobot                   https://gitlab.com/qnx/projects/trilobot.git                                   7585f5b84872814e229019a593c380a1fa5044eb
fetch_url hardware-component-samples https://gitlab.com/qnx/projects/hardware-component-samples.git                 6276447fac3bb2d251e2690ab627037b1990e509
fetch_url raspberry-pi-4-qnx-8.0     https://gitlab.com/qnx/custom-target-image-builds/raspberry-pi-4-qnx-8.0.git   b6f3b35966ef26dcb9c601ce948218b3adcda877

# Deterministic demo change in rpi-gpio: insert `flags` before `gpio` in rpi_gpio_msg_t.
# The stored assessment points at this exact commit SHA, so fail if it differs.
(
  cd /repos/rpi-gpio
  git checkout -q -b parallax-demo-add-flags
  awk 'NR==122 { print "    unsigned        flags;" } { print }' resmgr/public/sys/rpi_gpio.h > resmgr/public/sys/rpi_gpio.h.tmp
  mv resmgr/public/sys/rpi_gpio.h.tmp resmgr/public/sys/rpi_gpio.h
  GIT_AUTHOR_DATE='2026-12-15T00:00:00Z' GIT_COMMITTER_DATE='2026-12-15T00:00:00Z' \
    git -c user.name='QNX demo' -c user.email=demo@localhost -c commit.gpgsign=false \
    commit -qam 'Add flags to rpi_gpio_msg_t'
  head_sha="$(git rev-parse HEAD)"
  if [ "$head_sha" != "213c46c527fce6567ea6dbee45b6ff0fe28b0b66" ]; then
    echo "unexpected rpi-gpio demo commit SHA: $head_sha" >&2
    exit 1
  fi
  git checkout -q --detach 880d66fe20a3111e32a86eb8339e79bc43abbf36
  echo "branch rpi-gpio:parallax-demo-add-flags @ $head_sha"
)

# The commits of the pull requests that Parallax has analysed for the demo. The engine reads a pull
# request's base and head from branches of these checkouts, so re-running one of those analyses
# (or a new one on top of them) needs them to exist. The SHAs come from each stored report's
# manifest (manifest.base.repos / manifest.head.repos). Stored reports themselves live on the
# /data volume and do not depend on this.
branch() { # branch <repo> <branch> <sha> <remote-url>
  cd "/repos/$1"
  git fetch -q --depth 1 "$4" "$3"
  git branch -f "$2" "$3"
  cd ..
  echo "branch $1:$2 @ $3"
}
branch OpenShell parallax-pr-5052-base   d7b616895d8778320f994ddf14f4e89ab777f29c https://github.com/NVIDIA/OpenShell.git
branch OpenShell parallax-pr-5052-head   3e2dfab579465726d928f2a1d318c953efd9eca4 https://github.com/NVIDIA/OpenShell.git
branch NemoClaw  parallax-pr-13812-head  1f890f6073e19c40a3a52be59e40c6a6e51bf2b3 https://github.com/NVIDIA/NemoClaw.git
# Synthetic demo pull requests on a fork (spuentesp/openshell #1 and #2); their base is the pinned commit.
branch OpenShell parallax-pr-demo-1-head d3bef6d435d14829c38d77252c473e8ae0759f6e https://github.com/spuentesp/openshell.git
branch OpenShell parallax-pr-demo-2-head a5ec25f9ab7f35d3fea1020c0505e883dde2fa07 https://github.com/spuentesp/openshell.git
