# Zenith Runner

Standalone Runner engine for the Zenith organization. Source repository is public; execution credentials and operational usage data must remain private.

The engine implementation is being migrated from the KIT runner-engine package. No production host or GitHub App credentials are embedded in this repository.


## Reusable build workflow

Node.js repositories can call the public reusable workflow:

```yaml
jobs:
  build:
    uses: znth8/Runner/.github/workflows/runner-build.yml@main
    with:
      node-version: "22"
      working-directory: "."
      run-tests: true
```

Set `working-directory` to the project subdirectory when `package.json` is not at the repository root. The workflow checks out the caller repository, installs dependencies with lifecycle scripts disabled, and runs its declared build and test scripts. Caller repositories retain their own workflow runs and logs. GitHub Actions billing follows the caller repository: public standard hosted runners are free, while private repositories follow their account plan and included quota.

This reusable workflow is a Node.js build helper. It does not start the persistent multi-provider daemon or provision a remote host. Persistent daemon activation still requires a separately approved host and scoped credentials.
