# Zenith Runner Engine

Standalone execution engine for Zenith. This repository owns the Runner implementation, its build/test pipeline, and operational packaging. KIT remains a separate private repository.

## What is included

- KURP job envelope, state normalization, provider contract and error classification.
- Persistent priority scheduler, idempotency and durable file-backed queue.
- Provider manager, health/capability routing, quota checks and resource-aware selection.
- GitHub Actions, Cloudflare Workers Builds, CircleCI and local-runner adapters.
- Zero-cost guard, quota forecasting, resource manager and bounded retry/failover.
- Artifact registry with SHA-256 integrity, build cache, job deduplication and dependency graph intelligence.
- Repository adapter, trust/security gateway, redacted audit log, daemon and CLI.
- Docker runner manager, GitHub App token provider, egress gateway, host configuration and systemd unit.

## Cost policy

The CI pipeline uses GitHub-hosted standard runners and only runs for Runner source/workflow changes or manual dispatch. No paid provider fallback is configured. External providers remain disabled unless their current free entitlement and remaining quota are verified. Unknown cost or quota must fail closed. No billing is enabled by this project.

## Security

Credentials are supplied by the runtime environment and are never committed. Job workspaces and runner resources are isolated per repository. Untrusted jobs must not receive credentials or production secrets. Docker containers are not virtual machines; host firewall, disk quotas and Docker daemon access remain host-level trust boundaries.

The egress gateway enforces a hostname allowlist, rejects non-public DNS answers, and only permits HTTPS CONNECT on port 443. Runner containers use an internal Docker network and route outbound traffic through the gateway. Host firewall enforcement must be independently verified before production use.

## Build and test

Requires Node.js 22 or newer:

```sh
cd runner-engine
npm run build
npm run build:gate
npm test
```

The CI workflow runs these same checks on changes under `runner-engine/**`. It deliberately avoids recurring schedules, duplicate matrices, dependency downloads, and Docker image builds on every commit to conserve free Actions minutes.

## Activation status

A successful GitHub Actions job proves the source can build and test on a temporary hosted runner. It does not mean a persistent Zenith Runner daemon is online. Persistent operation requires a Linux host with Docker, a host configuration, and scoped GitHub App credentials. The daemon and deployment templates are prepared, but no production host or credentials are provisioned in this repository.

## Private repository execution model

The host daemon provisions ephemeral GitHub Actions self-hosted runners inside Docker containers on the Runner host. It registers each runner to one explicitly allowlisted private repository. The private repository's selected workflow is dispatched through the GitHub API and executes on that host; it does not execute on the reusable workflow's `ubuntu-latest` runner. Workflow history, logs, and artifacts remain attached to the private consumer repository.

The reusable workflow in `.github/workflows/runner-build.yml` is a separate convenience build helper. It runs on GitHub-hosted compute in the caller repository and is **not** the remote Runner execution path.

### Host-side queue submission (current interface)

The current supported submission interface is the host-side CLI. A repository-scoped profile in the protected host configuration must allowlist the repository, runner label, workflow filename, resource limits, and egress destinations.

```sh
node runnerctl.mjs enqueue \
  --repo OWNER/PRIVATE-REPO \
  --workflow runner-build.yml \
  --ref main \
  --label kit-private \
  --idempotency-key commit:SHA:build

node runnerctl.mjs list --repo OWNER/PRIVATE-REPO
node runnerctl.mjs get JOB_ID
node runnerctl.mjs cancel JOB_ID
```

An idempotency key is unique within a repository. Repeating a submission with the same key returns the original job instead of adding another queue entry. Use a new key for a genuinely new execution.

### Consumer workflow contract

A workflow dispatched by the daemon must declare the two string inputs used for correlation and runner selection. Its `run-name` must be the supplied job ID so the daemon can reconcile the GitHub Actions run with its persistent queue record. The job must target the exact self-hosted label configured for that repository.

```yaml
name: Runner Build
run-name: ${{ inputs.kit_job_id }}

on:
  workflow_dispatch:
    inputs:
      kit_job_id:
        description: Runner queue job identifier
        required: true
        type: string
      kit_runner_label:
        description: Repository-scoped Runner label
        required: true
        type: string

permissions:
  contents: read

jobs:
  build:
    runs-on: [self-hosted, linux, "${{ inputs.kit_runner_label }}"]
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - run: ./ci/build.sh
```

Do not add a `pull_request` trigger to this self-hosted workflow. Do not pass secrets to untrusted jobs. Restrict who can write workflows in the consumer repository: repository writers able to change a workflow may be able to execute code on its self-hosted runner. The daemon's workflow allowlist controls its own dispatches; it does not prevent a repository writer from manually triggering another eligible workflow.

### Integration boundary

The host CLI can enqueue, inspect, and cancel jobs. There is not yet an authenticated remote submission API or webhook endpoint for repository workflows to enqueue jobs directly. Do not expose the CLI, queue file, Docker socket, or host credentials over the network as a workaround. A remote intake adapter needs a separately reviewed authentication and authorization design before it is enabled.
