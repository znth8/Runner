#!/usr/bin/env bash
set -euo pipefail
IFS= read -r REGISTRATION_TOKEN
: "${RUNNER_REPOSITORY:?}"
: "${RUNNER_NAME:?}"
: "${RUNNER_LABELS:?}"
mkdir -p /runner-state
cp -a /opt/actions-runner-base/. /runner-state/
cd /runner-state
./config.sh --unattended --url "https://github.com/${RUNNER_REPOSITORY}" --token "$REGISTRATION_TOKEN" --name "$RUNNER_NAME" --labels "$RUNNER_LABELS" --ephemeral --disableupdate --work "_work"
unset REGISTRATION_TOKEN
nohup ./run.sh >> /runner-state/runner.log 2>&1 < /dev/null &
echo $! > /runner-state/runner.pid
