# Access and isolation

## Execution boundary

The reusable workflow runs in the calling repository's GitHub Actions context. It checks out that repository, executes its declared Node build script, and stores run history and artifacts under that repository's Actions area.

## Who can trigger it

GitHub workflow dispatch and repository workflow changes require repository write-level access. Merely following this public repository or viewing its source does not confer access to another repository.

This lightweight workflow is not an identity broker and does not independently query organization-administrator status. If a deployment requires **organization-admin-only** execution rather than the normal repository write permission boundary, the organization must enforce that through repository/organization Actions policy and access controls before enabling use. Do not claim that this workflow alone proves organization-admin identity.

## Data separation

- No shared job database or cross-repository log store is used.
- No consumer source code is copied into this repository.
- No secrets are requested from or written to this repository.
- Each caller retains its own Actions run history, logs, artifacts, and secret store.
- Concurrency groups include the caller repository and ref to avoid cross-repository collisions.

## Compute

Jobs use GitHub-hosted runners. Compute minutes and applicable limits belong to the caller's GitHub account/organization. Public source does not mean unlimited compute.

## Trust

Only use this workflow from repositories whose build scripts and dependencies you trust. Build scripts execute code from the caller repository.
