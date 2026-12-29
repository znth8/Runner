# Zenith Runner

Standalone Runner engine for the Zenith organization. Source code is public; execution credentials, webhook secrets, and operational job data remain private on the Runner host.

## Execution model

Private repositories submit work to the Runner host through an authenticated GitHub App Push webhook. The host verifies the webhook signature, immutable private-repository and organization IDs, App installation ID, approved branch/workflow policy, and the sender's active organization membership. It then enqueues the job in the host-local persistent queue.

The Runner daemon provisions one ephemeral Docker worker on the dedicated Runner host and registers it as a repository-scoped GitHub Actions self-hosted runner. The private repository receives a small `workflow_dispatch` wrapper run; that wrapper calls the reusable `.github/workflows/runner-build.yml` workflow in this repository. The reusable build job uses only the per-worker self-hosted label. Its preflight step refuses to continue unless GitHub identifies the machine as self-hosted and the worker name/label match the Runner-managed ephemeral worker. Each run's build artifacts can optionally be uploaded directly to that originating private repository's Actions run; no shared Google Drive is required.

**The customer build and test commands execute on the Runner host. They do not execute on a GitHub-hosted `ubuntu-latest` runner in the private repository. There is no hosted-compute fallback.** The private repository retains the workflow run history and artifacts.

The `Runner Engine CI` workflow uses a temporary GitHub-hosted runner only to validate this public Runner source repository. That validation job is not a customer build and is not the Runner execution path. The optional `Runner Access Check` is identity-only; it does not checkout or build caller code.

## Current activation status

- Runner engine, persistent host queue, GitHub App dispatcher, ephemeral Docker worker, per-worker routing, timeout/recovery logic, and signed push-webhook intake source are present.
- Automated build and tests validate the source on GitHub Actions.
- A dedicated Linux/Docker Runner host, GitHub App installation with the required permissions, webhook secret, HTTPS tunnel, host firewall enforcement, and real private-repository acceptance test are **not yet provisioned**.
- The webhook intake is disabled unless the protected host policy and webhook secret paths are configured.
- No production host or credential is embedded in this public repository.

## Runner-host build workflow

Copy `runner-engine/consumer-workflow.example.yml` into the private repository as the allowlisted workflow filename (for example `.github/workflows/kit-runner-build.yml`). The Runner host dispatches this workflow after an approved push webhook. The wrapper calls the public reusable workflow, whose build job runs on the ephemeral self-hosted worker provisioned by Runner.

Do not add `ubuntu-latest`, a hosted runner fallback, `pull_request`, or local build steps to the private wrapper. Its only purpose is to carry the queue job ID and per-worker label into the Runner-hosted reusable workflow.

## Security and cost boundaries

- Repository, organization, workflow, branch, installation, and membership policy are kept in protected host configuration.
- GitHub App private key and webhook secret are stored only on the Runner host.
- The webhook listener binds to loopback and must be reached through an HTTPS tunnel or reviewed reverse proxy; it must not bind directly to a public interface.
- Each ephemeral worker handles at most one job and gets a fresh random label. A job already dispatched to a worker is never silently reassigned to another label.
- When no job is queued or in flight, the worker count returns to zero.
- Unknown quota/cost, missing authorization, unavailable membership verification, or invalid host configuration fail closed.

## Optional identity-only access check

`.github/workflows/runner-access-check.yml` can be called separately to verify the configured GitHub OIDC caller allowlist. It does not checkout caller code or execute a build. It is not the private-repository build path; the signed Push webhook and Runner-host worker are used for actual work.
