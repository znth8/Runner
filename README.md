# Zenith Runner

Standalone Runner engine for the Zenith organization. Source repository is public; execution credentials and operational usage data must remain private.

The engine implementation is being migrated from the KIT runner-engine package. No production host or GitHub App credentials are embedded in this repository.

## Execution architecture

The repository contains the standalone Runner engine and host deployment package. The host daemon is designed to provision short-lived, repository-scoped Docker workers registered as GitHub Actions self-hosted runners. A workflow in an allowlisted private repository then executes on the Runner host, while its run history and artifacts remain in that private repository.

The reusable workflow `.github/workflows/runner-build.yml` is a separate hosted-build helper. It runs on GitHub-hosted compute in the caller repository and does not use the persistent Runner host.

## Current activation status

- Engine source, queue, dispatcher, Docker worker provider, daemon, CLI, and deployment templates are present.
- Build and automated tests run in GitHub Actions.
- The host-side CLI can enqueue and inspect jobs; repository-scoped idempotency is supported.
- A dedicated Linux/Docker host, GitHub App installation and credentials, host firewall validation, and a real private-repository worker acceptance test are not provisioned here.
- There is not yet an authenticated remote job-submission API for repositories to enqueue work directly. Do not expose host credentials, Docker socket, or queue files to bridge this gap.


## Reusable build workflow — closed caller access

Node.js repositories can call the reusable workflow:

```yaml
jobs:
  build:
    permissions:
      contents: read
      id-token: write
    uses: znth8/Runner/.github/workflows/runner-build.yml@main
    with:
      node-version: "22"
      working-directory: "."
      run-tests: true
```

The caller job must grant `id-token: write`. Before checkout or execution, the Runner workflow obtains a GitHub-signed OIDC token, verifies it against GitHub's public signing keys, and checks the actor ID, immutable repository ID, repository owner ID, caller workflow, and the exact Runner reusable workflow reference. No allowlist is accepted as a caller-supplied input.

The closed initial allowlist is:
- Owner actors: `194587145` (`znth8`) and `372102339` (`nznth`).
- Caller repositories: `znth8/Runner` (ID `1515873596`) and `znthapex/coven` (ID `1513940625`).

Both actor and repository identities must match. Reading the public Runner repository or knowing the workflow URL does not grant access. Additions require a reviewed change to `.github/actions/runner-access-gate/access-policy.json`.

The self-test validates the OIDC verifier with synthetic signed tokens, including deny paths, then invokes the reusable workflow from the Runner repository using a live GitHub OIDC token. The separate COVEN allowlist case is covered by signed unit-test fixtures; a live COVEN caller workflow has not yet been connected.


## Access-only workflow for non-Node repositories

A non-Node caller can validate its Runner admission without running a build:

```yaml
jobs:
  runner-access:
    permissions:
      id-token: write
    uses: znth8/Runner/.github/workflows/runner-access-check.yml@main
```

The access-only workflow performs only the signed OIDC identity check. It does not checkout the caller repository, install dependencies, execute caller code, or request any application secrets. COVEN is the first intended non-Node caller; the separate COVEN integration PR uses this workflow for an identity-only acceptance check.
