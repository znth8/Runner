# Zenith Runner Engine

Runner is the **repo-local execution engine for znth8/Runner**. Its engine code and policies live in this repository; GitHub-hosted compute supplies the temporary machine that executes each job.

## Operating model

- **Repo engine owns the work:** task scope, admission checks, job definition, build/test sequence, resource and cost policy, validation, artifact manifest, and evidence.
- **GitHub supplies compute:** GitHub-hosted Actions runners execute the approved job. They are ephemeral workers, not the orchestration brain.
- **No external machine:** the supported operating path does not require an Owner-owned VPS, Linux host, Docker host, or self-hosted GitHub runner.
- **Repo autonomy:** other repositories must have and operate their own repo-local engines. Runner is not a remote worker or shared compute service for them.

## GitHub-hosted execution

- `.github/workflows/runner-engine-ci.yml` is the automated GitHub-hosted compute adapter for Runner-owned changes.
- `.github/workflows/runner-host-build.yml` is a manual GitHub-hosted build path for an explicitly identified Runner task.
- `.github/workflows/runner-build.yml` is a reusable workflow protected by the signed OIDC admission gate. It admits only the immutable `znth8/Runner` repository identity; it must not be used as a general cross-repository build service.
- Workflow files are thin execution adapters. Project-specific decisions and checks belong in `runner-engine/`, not duplicated as ad-hoc workflow logic.
- **Important integration gap:** the existing `provider-github-actions.js` / `dispatcher.js` adapter still expects dynamic self-hosted runner labels. It cannot yet dispatch the `ubuntu-latest` hosted workflow. Keep that provider disabled until a hosted-only dispatch contract, bounded task-input schema, and end-to-end reconciliation test are implemented.
- Every workflow must use least-privilege permissions, pinned actions, bounded timeouts, and artifact retention appropriate to the task.

## Build and test

```sh
cd runner-engine
npm run build
npm run build:gate
npm test
```

Requires Node.js 22 or newer. Build output is written to `dist/` and includes a SHA-256 manifest for every packaged source file.

## Legacy host components

The Docker worker, self-hosted dispatcher, systemd unit, GitHub App host configuration, and host CLI remain in the source tree as **legacy/unactivated components**. They are not part of the approved operating path and must not be enabled or treated as dependencies. Retaining them avoids destructive removal before a separate cleanup and compatibility review.

## Compute, quota, and cost policy

- GitHub-hosted compute is subject to the repository/account plan, included quota, platform limits, and applicable GitHub terms.
- Budget guard remains IDR 0. No paid fallback, billing enablement, quota bypass, or external compute provider is authorized.
- If available quota or cost cannot be verified, hold cost-dependent work rather than dispatching it.
- GitHub-hosted runners are ephemeral. Durable queues, task state, logs, and artifacts must be stored through explicitly approved GitHub-native persistence (for example, bounded artifacts or repository-backed state with concurrency protection); never assume the runner filesystem persists between jobs.

## Artifact and log boundary

- Runner produces completed artifacts only for Runner-owned project tasks.
- Other repositories may consume an existing approved artifact read-only after provenance, digest, license, and authorization checks. They cannot trigger a new Runner build.
- The workflow uploads completed build output to its GitHub Actions run with bounded retention.
- KIT is the intended central archive, but KIT intake is not connected or runtime-verified. Do not claim Google Drive backup, automatic log transfer, or central retention until a secure KIT interface and end-to-end integrity test exist.
- Redact secrets and private payloads before any export. GitHub Actions platform logs remain subject to GitHub retention settings.

## Current operational status

- GitHub-hosted Runner build/test compute: implemented and previously CI-verified; validate the current change branch before merge.
- Repo-local engine modules (queue, scheduler, dispatcher, policy, recovery, provider adapters): source present; full GitHub-hosted orchestration integration is still PARTIAL and must not be represented as production-ready.
- Self-hosted Docker host: legacy source/config only; not part of the approved operating path and not activated.
- FACTORY task integration: not connected.
- KIT artifact/log intake: not connected.
- Cross-repository dispatch/worker use: prohibited; each repo operates its own engine.
