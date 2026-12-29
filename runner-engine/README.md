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

The host daemon provisions one ephemeral GitHub Actions self-hosted worker inside a Docker container on the Runner host, on demand for an allowlisted private repository. Each worker has a fresh, unique execution label and handles at most one dispatched job. The daemon never dispatches a second job to a worker that already has an in-flight job. After the job completes, the host removes the old worker and provisions a new worker for the next queued job; when no jobs are active, it scales the worker count down to zero. The private repository's workflow is only a dispatch/recording envelope; the actual build/test command executes inside the ephemeral Docker worker on the Runner host. Workflow history and logs remain attached to the private consumer repository. Set the optional `artifact_path` input (for example `dist/`) to upload build output as an artifact attached to that same private-repository run; leave it blank to skip uploads. No shared Drive or cross-repository artifact bucket is required.

The Runner Engine CI workflow uses temporary GitHub-hosted compute only to validate the public Runner source repository. That CI job is not a customer build and is **not** the remote Runner execution path. The reusable `.github/workflows/runner-build.yml` workflow uses `runs-on: self-hosted` with the unique label passed by the Runner host; customer build/test commands therefore run only on the Runner host.

### Host-side queue submission and GitHub push intake

The host-side CLI is available for trusted administration. For automated repository intake, the optional GitHub App webhook listens for signed `push` events. It enqueues only repositories whose immutable IDs, organization IDs, installation IDs, branch refs, and workflow are present in the protected webhook policy; the pusher must have an active `admin` or `member` role in that organization. The webhook does not run build commands. It only creates a local host-queue record. Configure the HTTPS webhook URL through a tunnel/reverse proxy to the loopback listener. The job timeout is end-to-end: time waiting in the host queue, waiting for the Runner worker, and actual execution all count toward the same deadline. Worker provisioning is demand-driven; idle repositories do not keep a warm self-hosted worker online.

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

A workflow dispatched by the daemon must declare the two string inputs used for correlation and runner selection. Its `run-name` must be the supplied job ID so the daemon can reconcile the GitHub Actions run with its persistent queue record. The job must target only the exact self-hosted label configured for that repository. Use the checked-in [consumer workflow example](consumer-workflow.example.yml) as the canonical template.

The manager generates a fresh 128-bit `kit-host-<32 hex characters>` label for each ephemeral worker, and the dispatcher sends that exact label instead of relying on the repository-wide profile label. The example also requires `RUNNER_ENVIRONMENT=self-hosted` and a Runner-managed ephemeral name (`kit-<8 hex characters>`). It exits before checkout/build if the job is not bound to that unique worker. **Do not add `ubuntu-latest`, a hosted fallback, or a `pull_request` trigger to this workflow.** If the Runner host has no available worker, the job must remain queued and then time out; it must never silently move computation to the private repository's hosted workflow runner.

Do not pass secrets to untrusted jobs. Restrict who can write workflows in the consumer repository: repository writers able to change a workflow may be able to execute code on its self-hosted runner. The daemon's workflow allowlist controls its own dispatches; it does not prevent a repository writer from manually triggering another eligible workflow.

### Integration boundary

The host CLI can enqueue, inspect, and cancel jobs. The optional signed GitHub Push webhook intake is also implemented: it authenticates the delivery with the App webhook secret, checks the private repository/organization/installation IDs and approved branch/workflow, then verifies the pusher's active organization membership using a Members: read installation token. The listener is loopback-only and remains disabled until the Owner provides the protected policy, webhook secret, App permission, HTTPS tunnel, and dedicated host. Do not expose the CLI, queue file, Docker socket, or host credentials over the network.
