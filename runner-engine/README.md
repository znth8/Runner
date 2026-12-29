# KIT Universal Multi-Provider Runner Engine — experimental candidate

KIT owns the canonical job contract, persistent queue/scheduler, provider registry, routing and zero-cost controls. Execution platforms are interchangeable providers, not the orchestrator.

## Source components

- KURP 1.0.0 job envelope, state normalization, provider contract and error classification.
- Persistent priority scheduler with idempotency and a durable file-backed queue.
- Provider Manager, health/capability routing, quota checks and resource-aware selection.
- GitHub Actions, Cloudflare Workers Builds and CircleCI adapters; Local Runner registry/provider.
- IDR 0 Cost Guard, quota manager/forecast, resource manager and bounded retry/failover.
- Artifact registry with SHA-256 integrity, trusted build cache, job deduplication and dependency graph intelligence.
- Repository adapter, trust/security gateway, redacted audit log, universal daemon and CLI.
- Existing repository-scoped Docker runner manager, GitHub App token provider, egress gateway, host config and systemd preparation.

## Cost policy

All providers are disabled by default. Enabling requires verified current account free-tier entitlement, remaining quota and zero incremental cost. Unknown cost/quota means QUOTA_BLOCKED. No paid fallback or billing activation.

Cloudflare Workers Builds is additionally blocked because the provider build endpoint may create production builds. It requires explicit production authorization and is not enabled by this package. CircleCI requires a verified build-only pipeline and account credits. GitHub Actions requires verified organization quota. Local compute is not presumed free.

## Security boundaries

Every repository has isolated runner resources and every job has an isolated workspace. Untrusted jobs receive no credentials or production secrets. Provider credentials are retrieved via scoped callbacks, never placed in job envelopes. Docker host/admin remains trusted; containers are not VMs. Host firewall, disk quota, durable audit and independent isolation review remain mandatory host-level controls.

The egress gateway enforces a hostname allowlist, rejects non-public DNS answers, and only permits HTTPS CONNECT to port 443. Runner containers use a Docker internal network and route outbound traffic through the gateway. The host firewall and Docker daemon remain separate trusted controls; the gateway alone does not prove host-level network isolation. See [GITHUB_APP_AND_FIREWALL_SETUP.md](./GITHUB_APP_AND_FIREWALL_SETUP.md) before provisioning any real runner.

## Universal daemon and CLI

The universal daemon uses an absolute KIT_UNIVERSAL_CONFIG path and a host-side createUniversalConfig factory. The universal CLI accepts only repositories and commands present in that config. The example configuration intentionally has no enabled providers and no registered repository profiles.

## Build-first gate and CI

Run npm run build, then npm run build:gate. The gate checks implementation source completeness and package inclusion. The CI workflow runs tests and isolated Docker runtime smoke only after the BUILD gate succeeds, then preserves the build artifact. The BUILD gate is not a substitute for security review, typecheck, provider acceptance, or host-level firewall verification.

## Operational status

The package is private and unpublished. No real provider is activated. No host, GitHub App permission, credential, free quota, billing, deployment or consumer workflow is provisioned by this package. Live GitHub runner registration, host firewall enforcement, disk quotas, durable remote audit, and consumer acceptance remain separate gates until verified in the target environment.


## Reusable build workflow

The repository also provides `.github/workflows/runner-build.yml` as a lightweight GitHub Actions reusable workflow for Node.js caller repositories. It checks out the caller repository, supports a configurable project subdirectory, installs dependencies with lifecycle scripts disabled, and runs declared build/test scripts. The workflow is a build helper only; it does not activate the multi-provider daemon, provision host infrastructure, or configure credentials. The caller repository owns its run history and its GitHub Actions billing context.
