# Repository-local execution and artifact handoff contract

## Roles

- An upstream task coordinator owns intake, prioritization, task envelopes, and dispatch decisions.
- Runner owns its own source, generic Runner engine, validation rules, and Runner-project compute. Runner is not a central scheduler or shared compute provider for other repositories.
- Each consumer repository owns its own specialized local engine, validation, workflow, and GitHub Actions compute. Its workload must execute in that repository's own context, not on Runner.
- A downstream artifact archive receives completed outputs and evidence through a destination-owned, pull-oriented process. It does not dispatch work or trigger builds.

## Handoff model

1. The coordinator sends a bounded task envelope to the repository that owns the work.
2. That repository validates its identity, task type, immutable source ref, limits, paths, and approvals.
3. Its own local engine executes on its own GitHub Actions compute.
4. It emits a completed artifact manifest with source commit, task identity, byte size, SHA-256 digest, test evidence, and data classification.
5. The archive independently pulls, verifies, admits, and records the completed artifact. The producer never receives archive credentials.

Runner's generic engine is a repository-owned implementation, not a mandatory execution hop for other repositories. Repositories may implement compatible specialized engines without delegating their compute to Runner.

## Boundaries

- No cross-repository checkout/build/test/repair through Runner.
- No consumer-triggered build or shared compute.
- No unauthenticated public task intake, arbitrary workflow dispatch, or credential sharing.
- No private repository names, routing tables, internal topology, or master architecture map in public documentation.
- No private or sensitive data in public artifacts, logs, caches, releases, or commits.
- Artifact transfer remains inactive until destination-owned authenticated pull, independent integrity verification, negative tests, and end-to-end acceptance pass.

This contract documents intended separation of duties; it does not claim live coordinator dispatch or archive integration. Track code, CI, dispatch, transfer, and end-to-end acceptance independently.
