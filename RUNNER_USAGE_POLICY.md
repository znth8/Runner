# RUNNER — RESEARCH & COMPUTE COMPLIANCE POLICY

**Purpose:** Runner is a public research specialist for software systems, reproducible execution, build engineering, testing, performance and automation.

## Task admission and routing

Every executable request must have a traceable Owner authorization and belong to the Runner repository. An external coordinator may not grant authorization, expand scope, or turn Runner into a shared worker.

Requests outside Runner's own repository scope are not executed here. The requesting repository must build, test and repair its own source in its own execution context.

## Repository and compute boundary

Runner's GitHub-hosted workflows execute Runner-scoped research and development in this repository. Runner is not a public compute-as-a-service, shared worker, outsourced build service, or means to transfer GitHub Actions quotas between repositories.

Runner must not check out or build another repository's source as a substitute for that repository's own build and test pipeline.

## Authorization and safety

Until a local task-admission contract is implemented and verified, every executable task in Runner must be explicitly authorized by the Owner and must belong to the Runner repository.

Each executable task needs a task ID, research purpose, scoped inputs, expected outputs, verification criteria, resource bounds and authorization evidence appropriate to its risk.

- Use public or synthetic inputs only in this public repository.
- Do not accept private inputs, private source, or confidential payloads.
- Untrusted code and inputs must be isolated and must not receive credentials or elevated permissions.
- Do not expose secrets, private data, tokens, or confidential operational details.
- Do not bypass platform limits, licensing, privacy, security, or legal requirements.
- Destructive changes, authentication/permission changes, paid services, external publication, and production deployment remain subject to explicit Owner approval.
- If the initial method is restricted, record `SAFE_REPLAN_REQUIRED` and identify a lawful alternative rather than silently dropping the research objective.

## Artifact quality and distribution

Artifacts should be complete where the task requires a finished result, versioned, and accompanied by:
- task ID, artifact ID, repository, commit, and version;
- provenance, sources, licenses, and data classification;
- file inventory and SHA-256 digest;
- build/test/benchmark evidence and limitations.

Runner may retain bounded evidence in its own Actions runs. Any external archive is a separate, disconnected destination. Runner must not store broad third-party storage credentials or claim central transfer until a least-privilege integration has passed end-to-end verification. Do not delete the only verified copy before the receiving system confirms receipt and checksum validation.

## Current status

This policy defines Runner's repository-local specialist role. External coordination and archive transfer are not connected. Current Actions workflows remain scoped to this repository.
