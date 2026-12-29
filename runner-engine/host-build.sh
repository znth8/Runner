#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
command -v docker >/dev/null
command -v node >/dev/null
NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
test "$NODE_MAJOR" -ge 22
test "$(docker info --format '{{.OSType}}')" = "linux"
docker info >/dev/null
RUNNER_VERSION="${RUNNER_VERSION:-2.339.0}"
docker build --pull --build-arg "RUNNER_VERSION=$RUNNER_VERSION" -f "$ROOT/Dockerfile" -t kit-github-runner:local "$ROOT"
docker build --pull -f "$ROOT/Dockerfile.egress" -t kit-egress-gateway:local "$ROOT"
docker image inspect kit-github-runner:local >/dev/null
docker image inspect kit-egress-gateway:local >/dev/null
printf 'KIT runner images built: runner=%s gateway=%s\n' "$RUNNER_VERSION" "Node 22"
