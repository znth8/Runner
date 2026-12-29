# Runner

A public, reusable GitHub Actions build runner for the Zenith organization.

## What is public

This repository contains generic Runner engine source, reusable workflow code, and documentation. Consumer repository source, build logs, artifacts, secrets, tokens, and private usage history are not collected here.

## Use from a repository

Create `.github/workflows/build.yml` in the repository that should run its own build:

```yaml
name: Build

on:
  workflow_dispatch:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  build:
    uses: znthapex/Runner/.github/workflows/runner-build.yml@main
    with:
      node-version: "22"
      run-tests: true
```

The reusable workflow checks out the **caller repository**, not this public Runner repository. Build output and workflow history therefore stay with the caller repository.

## Access model

- The Runner source is public and may be viewed or reused.
- A public follower does not gain write access to another repository.
- GitHub requires sufficient write permission on the caller repository to trigger or modify its workflows.
- Repository owners should grant write access only to trusted contributors. Organization owners can further restrict who may manage Actions and workflow permissions in organization settings.
- This workflow does not grant access to secrets or private data in this repository.
- No shared central usage database exists; each caller repository retains its own Actions history and artifacts.

## Scope and limitations

The reusable workflow is a lightweight GitHub-hosted Node.js build runner, not a continuously running daemon or general remote shell. It is subject to the caller's GitHub Actions quota and policy. It runs `npm run build` when declared, then optionally `npm test`; dependency installation is lockfile-first.

The `runner-engine/` directory also contains the standalone multi-provider daemon and CLI implementation. Its source build, build gate, and automated tests have passed on `main`; this does **not** mean a real provider or host is active. Provider credentials, verified free quotas, host isolation, and consumer integration remain external activation gates. Providers are disabled by default and unknown cost/quota must remain blocked.

## No secrets in logs

Do not print tokens, credentials, environment secrets, or private configuration from build scripts. Use the caller repository's own Actions secrets and permissions.
