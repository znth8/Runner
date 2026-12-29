# Zenith Runner

Reusable build workflow and supporting Runner engine for private repositories.

## Default execution model

The standard build path uses **GitHub-hosted Actions compute**. A private repository manually starts a workflow, which calls the public reusable workflow in this repository. The called build runs on `ubuntu-latest` using the caller repository's GitHub Actions context.

The checkout remains the caller's private repository. GitHub checks it out only into the temporary hosted runner for that workflow; the source is not copied into this public Runner repository. Workflow logs, run history, and optional build artifacts remain attached to the private caller's Actions run.

**No separate Linux machine, Docker host, GitHub App, webhook service, Google Drive, or external task queue is required for this build path.** GitHub Actions provides the workflow queue and compute.

## Quick setup in a private repository

1. Copy [the consumer workflow example](runner-engine/consumer-workflow.example.yml) into the private repository as `.github/workflows/runner-build.yml`.
2. Open the private repository's **Actions** tab.
3. Select **Runner Build** and choose **Run workflow**.
4. To save build output, enter its relative path in the optional `artifact_path` input (for example, `dist/`). The artifact is attached to that private repository's workflow run and retained for 7 days.

The caller job needs `id-token: write` so the reusable workflow can perform the signed OIDC admission check. The caller's repository, owner, actor, and reusable workflow reference are checked against the closed policy in `.github/actions/runner-access-gate/access-policy.json` before checkout or build. New private callers must be explicitly allowlisted by immutable repository and owner IDs.

The reusable workflow currently builds Node.js projects with npm. It uses a read-only `GITHUB_TOKEN` permission set, does not persist checkout credentials, and does not receive application secrets. The workflow is manual-dispatch only by default to avoid consuming Actions compute on every push.

## Compute and cost

For reusable workflows, GitHub selects the hosted runner from the **caller repository's context**, and GitHub charges the caller repository owner for private-repository usage. The actual included compute amount depends on that account's GitHub plan. Usage beyond its included amount may be billed or blocked, depending on billing settings. Use the manual trigger, 30-minute job timeout, and optional 7-day artifact retention to keep usage bounded.

Public repositories have different standard-runner billing treatment. See the official [GitHub Actions billing documentation](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## Security boundaries

- Private code is checked out by the caller's workflow, not committed or mirrored into the public Runner repository.
- The OIDC gate validates GitHub-signed caller identity before code checkout.
- The called workflow grants only `contents: read` and `id-token: write`; it does not pass private application secrets to build steps.
- Checkout uses `persist-credentials: false`.
- Build and test commands execute in GitHub's temporary hosted runner. They are discarded after the run; only the explicitly uploaded artifact is retained in the private caller repository.
- Enable public reusable workflows in the owning organization if its Actions policy blocks them.

## Optional advanced host engine

The repository still contains an optional self-hosted/Docker engine, daemon, queue, and deployment material for a separate advanced deployment. That path is **not used by the default private-repository build workflow** and does not need to be configured to use GitHub-hosted compute.
