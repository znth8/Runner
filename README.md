# Zenith Runner

Standalone Runner engine for the Zenith organization. Source repository is public; execution credentials and operational usage data must remain private.

The engine implementation is being migrated from the KIT runner-engine package. No production host or GitHub App credentials are embedded in this repository.

## Reusable build workflow

Node.js repositories can call the public reusable workflow:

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

The caller job must grant `id-token: write`. The Runner workflow validates a GitHub-signed OIDC token before checkout or execution. The token is checked against GitHub's signing keys and bound to the actor ID, immutable caller repository ID, repository owner ID, caller workflow, and exact reusable workflow file. No access allowlist is accepted as a caller-supplied workflow input.

### Closed initial allowlist

- Owner actors: `194587145` (`znth8`) and `372102339` (`nznth`).
- Caller repositories: `znth8/Runner` (repository ID `1515873596`) and `znthapex/coven` (repository ID `1513940625`).

Both the actor ID and the immutable repository/owner identity must match. Being able to read this public repository, or merely knowing its workflow URL, does not grant access. Additional actors or repositories require a reviewed change to `.github/actions/runner-access-gate/access-policy.json`; caller inputs cannot expand the allowlist.

Set `working-directory` to the project subdirectory when `package.json` is not at the repository root. The workflow checks out the caller repository, installs dependencies with lifecycle scripts disabled, and runs its declared build and test scripts. Caller repositories retain their own workflow runs and logs. GitHub Actions billing follows the caller repository: public standard hosted runners are free, while private repositories follow their account plan and included quota.

This is a Node.js build helper, not a persistent daemon or remote shell. It does not provision a remote host or activate provider credentials. Persistent Runner operation requires a separately approved host and scoped credentials.

## Access-gate validation

The access verifier is tested with generated RSA keys and synthetic OIDC claims. Negative tests cover unapproved actors and repositories, mismatched immutable IDs, wrong caller/called workflow references, issuer/audience errors, expiry, invalid signatures, unknown signing keys, and unavailable OIDC/JWKS services.

The initial self-test calls the reusable workflow from the Runner repository. The COVEN repository is allowlisted but its caller workflow integration is a separate change and must grant `id-token: write` on the calling job.
