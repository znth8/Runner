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
