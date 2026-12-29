# Zenith Runner

Reusable build workflow and supporting Runner engine for private repositories.

## Default execution model

The standard build path uses **GitHub-hosted Actions compute**. A private repository manually starts a workflow, which calls the public reusable workflow in this repository. The called build runs on `ubuntu-latest` using the caller repository's GitHub Actions context.

The checkout remains in the caller's private repository. GitHub checks it out only into the temporary hosted runner for that workflow; the source is not copied into this public Runner repository. Workflow logs, run history, and optional build artifacts remain attached to the private caller's Actions run.

**No separate Linux machine, Docker host, GitHub App, webhook service, Google Drive, or external task queue is required for this build path.** GitHub Actions provides the workflow queue and compute.

## Quick setup in a private repository

Copy [the consumer workflow example](runner-engine/consumer-workflow.example.yml) into the private repository as `.github/workflows/runner-build.yml`. Then open the private repository's **Actions** tab, select **Runner Build**, and choose **Run workflow**.

The reusable workflow accepts project-specific commands, so Node.js, TypeScript, Python, Go, Rust, and other projects can supply the appropriate setup, install, build, and test commands. For example:

```yaml
jobs:
  build:
    permissions:
      contents: read
      id-token: write
    uses: znth8/Runner/.github/workflows/runner-build.yml@92e5254a8acef13638f8efc76b4514c920450caa
    with:
      working-directory: "worker"
      node-version: "22"
      install-command: "npm install"
      build-command: "npm run types"
      test-command: "npm test"
```

Set `node-version` only when the project needs Node.js. For other stacks, use `setup-command` to install or prepare tools available on the hosted Ubuntu image, and set the project's own build/test commands.

The caller job must grant `id-token: write` so the reusable workflow can perform the signed OIDC admission check. The caller's actor, immutable repository ID, owner ID, and called Runner workflow reference are checked against the closed policy in `.github/actions/runner-access-gate/access-policy.json` before checkout or build. New private callers must be explicitly allowlisted by verified immutable IDs.

To save build output, pass a relative path such as `dist/` through the optional `artifact_path` input. The artifact is attached to the same private repository's workflow run with 7-day retention. Leave it blank when no output artifact is needed.

The example uses manual dispatch by default so builds do not consume Actions compute on every push.

## Compute and cost

For reusable workflows, GitHub selects the hosted runner from the **caller repository's context**, and usage is charged to the caller repository owner. The included compute allowance depends on the owner's GitHub plan. Usage beyond that allowance may be billed or blocked, depending on billing settings. The reusable build has a 30-minute timeout and optional 7-day artifact retention to bound usage.

Public repositories have different standard-runner billing treatment. See the official [GitHub Actions billing documentation](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

## Security boundaries

- Private code is checked out by the caller's workflow, not committed or mirrored into the public Runner repository.
- The OIDC gate validates GitHub-signed caller identity before code checkout.
- The called workflow grants only `contents: read` and `id-token: write`; it does not pass application secrets to build steps.
- Checkout uses `persist-credentials: false`.
- Build and test commands execute in GitHub's temporary hosted runner. They are discarded after the run; only an explicitly uploaded artifact is retained in the private caller repository.
- Enable public reusable workflows in the owning organization if its Actions policy blocks them.

## Optional advanced host engine

The repository still contains an optional self-hosted/Docker engine, daemon, queue, and deployment material for a separate advanced deployment. That path is **not used by the default GitHub-hosted build workflow** and does not need to be configured to use GitHub-hosted compute.
