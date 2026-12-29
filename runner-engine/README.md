# Zenith Runner Engine

This package is the execution engine for the **znth8/Runner repository only**. Its purpose is to build, test, and package Runner-owned source and artifacts. It is not a shared compute service, cross-repository build service, or remote worker for other repositories.

## Execution modes

### GitHub-hosted CI fallback

- `.github/workflows/runner-engine-ci.yml` builds and tests Runner source on `ubuntu-latest`.
- `.github/workflows/runner-build.yml` is a reusable workflow whose signed OIDC gate admits only the immutable `znth8/Runner` repository identity.
- GitHub-hosted execution remains scoped to the Runner repository. A reusable workflow does not transfer compute ownership or billing away from its caller.
- GitHub-hosted compute may be used only within the current GitHub plan and policy. The local host is not activated by this workflow.

### Optional Owner-owned self-hosted machine

- `runner-engine/Dockerfile`, `docker.js`, `manager.js`, and `daemon.mjs` implement an optional ephemeral Docker runner host.
- `runner-engine/runner-targets.example.json` contains exactly one allowed target: `znth8/Runner`.
- `runner-engine/deploy/installations.example.json` contains only the Runner repository installation placeholder.
- `.github/workflows/runner-host-build.yml` builds and tests Runner-owned source on a dynamically labelled ephemeral self-hosted worker.
- The local host dispatches only `runner-host-build.yml` in `znth8/Runner`. The host configuration and runtime entrypoints fail closed if another repository is added.
- The GitHub App must be installed on the Runner repository only. Keep its private key outside the repository with restrictive file permissions.
- Push-webhook intake is disabled for this personal-account repository. Use the Owner-controlled local queue CLI until a separately authenticated FACTORY interface is implemented.

The optional host requires an Owner-controlled Linux machine with Docker, Node.js 22+, and network access. The source code and configuration template do not mean a host is installed or running.

## Build and test

```sh
cd runner-engine
npm run build
npm run build:gate
npm test
```

Requires Node.js 22 or newer. Build output is written to `dist/` and includes a SHA-256 manifest for every packaged source file.

## Local host preparation

1. Install a GitHub App on `znth8/Runner` only. Give it only the repository permissions required for ephemeral runner registration/removal and workflow dispatch. Do not install it on ZENITH, LABRUN, KIT, or other repositories.
2. Copy `runner-targets.example.json` to the protected host configuration directory. Keep the single `znth8/Runner` target and `runner-host-build.yml` allowlist unchanged.
3. Put the real App installation ID in the host-only installation file. Put the App private key in a separate protected file; never commit it.
4. Build the optional local Docker images with `./host-build.sh`.
5. Install the systemd unit only on the Owner-controlled Linux host and start the daemon after the local configuration has passed review.
6. Submit an Owner-authorized Runner-owned build task through the local CLI, for example:

```sh
node runner-engine/runnerctl.mjs enqueue --repo znth8/Runner --workflow runner-host-build.yml --ref main --label runner-self
```

Do not run this command until the GitHub App, Docker host, service identity, filesystem permissions, and audit path are configured on the Owner's machine.

## Compute and zero-cost policy

- The default GitHub-hosted CI is for this public Runner repository only.
- The optional self-hosted Docker host uses Owner-owned hardware; it is not a way to move another repository's compute workload onto Runner.
- All optional external providers remain disabled until their zero-cost quota and entitlement can be verified. No paid fallback, billing enablement, or quota bypass is allowed.
- Budget guard remains IDR 0. If a provider's cost or quota is unknown, the job is held rather than dispatched.
- A self-hosted machine may still create local electricity, internet, and hardware costs; do not describe it as literally cost-free.

## Artifact and log boundary

- Runner produces completed artifacts only for Runner-owned project tasks.
- Other repositories may consume an existing approved artifact read-only after provenance, digest, license, and authorization checks. They cannot trigger a new Runner build.
- The local workflow uploads the completed build package to its own GitHub Actions run with 7-day retention.
- KIT is the intended central archive, but KIT intake is not connected or runtime-verified. Do not claim Google Drive backup, automatic log transfer, or central retention until a secure KIT interface and end-to-end integrity test exist.
- Redact secrets and private payloads before any export. GitHub Actions platform logs remain subject to GitHub retention and are not removed by exporting a copy.

## Current operational status

- GitHub-hosted Runner source CI: implemented; check the latest Actions run for the exact commit.
- Self-hosted machine code and Docker configuration: present.
- Self-hosted machine installation and activation: not verified.
- GitHub App installation/private-key configuration: not configured by this repository change.
- FACTORY task integration: not connected.
- KIT artifact/log intake: not connected.
- Cross-repository dispatch/worker use: prohibited.
