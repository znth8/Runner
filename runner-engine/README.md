# Zenith Runner Engine

Source package for the Runner workflow and optional execution backends. The recommended private-repository build path is the reusable GitHub Actions workflow documented in the root README.

## Default private-repository build path

- A private repository runs a manual `workflow_dispatch` workflow.
- The consumer calls `.github/workflows/runner-build.yml` from this public repository.
- The reusable workflow runs on `ubuntu-latest` in the **caller's GitHub Actions context**. GitHub checks out the caller's private repository into the temporary runner.
- A signed GitHub OIDC admission action checks the caller's actor, immutable repository ID, owner ID, and called-workflow reference before checkout.
- Each private caller provides its own working directory, toolchain setup, install, build, and test commands.
- Selected build output can optionally be uploaded as an artifact in the private caller's workflow run.

No external server, Docker host, GitHub App, push webhook, Google Drive, or separate task queue is required for this standard path. GitHub Actions provides both the queue and compute. Manual dispatch keeps Actions usage predictable.

## Build and test this source package

Requires Node.js 22 or newer:

```sh
cd runner-engine
npm run build
npm run build:gate
npm test
```

The Runner Engine CI workflow runs these checks on source changes. CI validates the public Runner source; private consumer builds run separately in the caller's own workflow context.

## Cost policy

GitHub-hosted compute for private repositories is charged to the caller repository owner and draws from that account's included compute allowance. The allowance depends on the owner's GitHub plan. Additional usage can be billed or blocked according to account billing settings. The reusable build has a 30-minute timeout, no automatic push trigger, and optional artifact upload with 7-day retention. No paid third-party compute fallback is configured.

## Security

The reusable workflow:
- Uses GitHub's signed OIDC token to validate the calling repository before checkout.
- Restricts the token to `contents: read` and `id-token: write`.
- Does not persist checkout credentials.
- Does not receive application secrets.
- Executes only inside a temporary GitHub-hosted runner; the private repository remains the run-history and artifact owner.

Keep the caller allowlist in `.github/actions/runner-access-gate/access-policy.json` narrow. New callers must be added with verified immutable repository and owner IDs. Organization policy must permit public reusable workflows from this repository.

## Optional advanced self-hosted engine

This package also retains a separate daemon, persistent queue, Docker provider, GitHub App client, and host deployment templates. They are optional advanced components and are not part of the default GitHub-hosted build path. Do not configure them for ordinary private-repository builds.
