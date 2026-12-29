# Runner

A public, reusable GitHub Actions build runner.

## What is public

This repository contains generic workflow code and documentation only. It does not store consumer repository source, build logs, artifacts, secrets, tokens, or private usage history.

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
- GitHub only allows users with sufficient write permission on the caller repository to trigger its workflows.
- Repository owners should grant write access only to trusted contributors. Organization owners can further restrict who may manage Actions and workflow permissions in organization settings.
- This reusable workflow does not grant access to secrets or private data in this repository.
- No shared central usage database exists; each caller repository retains its own Actions history and artifacts.

## Scope and limitations

This is a lightweight GitHub-hosted Node.js build workflow, not a continuously running daemon or a general remote shell. It uses GitHub-hosted runners and is subject to the caller's GitHub Actions quota and policy. It runs `npm run build` when declared, then optionally `npm test`; dependency installation is lockfile-first.

The older `runner-engine/` daemon sources are an incomplete experimental implementation and are not invoked by this workflow. They must not be treated as production-ready until their missing modules, host configuration, and isolation controls are completed and validated.

## No secrets in logs

Do not print tokens, credentials, environment secrets, or private configuration from build scripts. Use the caller repository's own Actions secrets and permissions.
