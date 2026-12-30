# RUNNER — RESEARCH & COMPUTE COMPLIANCE POLICY

**Purpose:** Runner is the software-systems, reproducible execution, build engineering, testing, and automation research specialist in the six-repository research ecosystem.

## Task admission and routing
Every legitimate research request must be recorded by the coordinating task system. Factory is intended to route tasks to the best specialist. Runner may lead tasks in its documented domains and may contribute bounded technical sub-tasks to cross-disciplinary work.

A task outside Runner's domains is routed or split; it is not silently discarded. Current Factory dispatch remains planned until identity, authorization, scope, and end-to-end behavior are verified.

## Repository and compute boundary
Runner's GitHub-hosted workflows execute Runner-scoped research and development in this repository. Runner is not a public compute-as-a-service, shared worker, outsourced build service, or means to transfer GitHub Actions quotas between repositories.

Runner must not check out or build another repository's source as a substitute for that repository's own build and test pipeline. Each specialist repository runs its own scoped workflows under its own repository context.

## Authorization and safety
Until an Owner-approved task-admission contract is implemented and verified, every executable task in Runner must be explicitly authorized by the Owner and must belong to the Runner repository. Factory is the intended coordinator for task tracking and routing, but it does not independently grant authorization or expand the approved scope. Any future OPS/STEWARD delegation must be explicit, bounded, and traceable to the Owner.

Each executable task needs a task ID, research purpose, scoped inputs, expected outputs, verification criteria, resource bounds, and authorization evidence appropriate to its risk.

- Public or synthetic inputs are preferred; private inputs require explicit authorization and an approved private channel.
- Untrusted code and inputs must be isolated and must not receive credentials or elevated permissions.
- Do not expose secrets, private data, tokens, or confidential operational details.
- Do not bypass platform limits, licensing, privacy, security, or legal requirements.
- Destructive changes, authentication/permission changes, paid services, external publication, and production deployment remain subject to explicit Owner approval.
- If the initial method is restricted, record `SAFE_REPLAN_REQUIRED` and identify a lawful alternative rather than silently dropping the research objective.

## Artifact quality and KIT
Artifacts should be complete where the task requires a finished result, versioned, and accompanied by:
- task ID, artifact ID, repository, commit, and version;
- provenance, sources, licenses, and data classification;
- file inventory and SHA-256 digest;
- build/test/benchmark evidence and limitations.

KIT is the intended central archive. Runner must not store broad third-party storage credentials or claim central transfer until a least-privilege integration has passed end-to-end verification. Do not delete the only verified copy before KIT confirms receipt and checksum validation.

## Current status
This policy defines the intended specialist role. Factory routing and KIT transfer must be verified separately before either is described as operational. Current Actions workflows remain scoped to this repository.
