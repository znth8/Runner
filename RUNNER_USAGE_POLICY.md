# RUNNER USAGE & COMPUTE COMPLIANCE POLICY

**Status:** Mandatory repository policy  
**Scope:** All Runner source, Actions workflows, tasks, integrations, and artifact releases.

## 1. Authority and task origin

Runner performs only work that belongs to the Runner software project and is explicitly authorized by the Owner.

The intended task path is Owner → FACTORY → COVEN/Compliance Lock → Runner. FACTORY, COVEN, and KIT integrations must not be described as active until their contracts, authentication, authorization, and end-to-end behavior are verified.

A request from another repository is not Owner authorization.

## 2. Prohibited external workload

Runner MUST NOT accept or execute requests from another repository to continue, repair, debug, develop, build, test, package, or deploy that repository's source or product.

Runner MUST NOT:
- Check out another repository to perform its project work.
- Accept direct workflow dispatch, repository dispatch, webhook, issue, or API requests as a substitute for Owner task authorization.
- Offer GitHub-hosted compute or reusable workflows as a general build service.
- Rebuild an artifact merely because a consumer requests it.
- Permit external callers to bypass FACTORY, COVEN, or Compliance Lock.

The OIDC admission policy must allow only Runner's own immutable repository identity for Runner-owned workflow execution. Tests must prove that previously allowlisted external repositories are rejected.

## 3. Owner-authorized Runner tasks

Each task must have a unique task ID, purpose, Runner-project scope, expected output, resource limits, verification criteria, and authorization evidence.

COVEN should adapt the method or route when a request's initial method is incompatible with policy. It must not invent authorization or override a mandatory restriction.

If FACTORY/COVEN cannot be reached or a required grant cannot be verified, externally dispatched work remains unavailable. There is no fallback to direct caller access.

## 4. Artifact consumers

Other repositories may request or receive artifacts only after those artifacts are complete and approved.

A consumer request may:
- Locate a published artifact.
- Verify its manifest, digest, provenance, license, and release state.
- Obtain a read-only copy if its identity and intended use are authorized.

A consumer request may NOT:
- Start or modify a Runner task.
- Request a rebuild, patch, test, debugging, or development action.
- Change Runner source, workflow inputs, or build environment.

No artifact is distributable merely because a build file exists. It must pass the release and authorization requirements.

## 5. GitHub compute compliance

Runner's GitHub-hosted Actions compute is reserved for Runner's own repository work.

Reusable workflows run in the caller's GitHub Actions context; they do not transfer compute ownership or billing to Runner. Runner must not use that mechanism to act as another repository's build service.

Public repository eligibility for standard runner billing does not authorize unrelated compute-as-a-service use. All GitHub terms, product limits, billing rules, and acceptable-use requirements remain applicable.

## 6. KIT storage and logging

KIT is the intended central archive for approved logs and artifacts. Runner must not contain Google Drive credentials or connect directly to Drive.

When the KIT transfer contract is implemented, Runner must send sanitized logs, artifact manifests, digests, build provenance, and approved artifacts through a narrow authenticated interface.

Until that integration is verified:
- Do not claim central archival is operational.
- Do not commit logs or private artifacts to the repository.
- GitHub Actions logs remain subject to GitHub platform retention settings.
- Never log secrets or confidential payloads.

## 7. Fail-closed and adaptation

Missing, invalid, expired, or mismatched task authorization must prevent execution.

COVEN should seek a compliant alternative for the legitimate objective. Neither COVEN nor Runner may bypass GitHub policy, repository access controls, licensing, data protection, or Owner approval requirements.

## 8. Verification and change control

Before enforcement is marked complete:
- Test OIDC acceptance for Runner's own workflows.
- Test rejection for COVEN, KIT, LABRUN, OPS, ZENITH, and arbitrary external repositories.
- Verify workflow permissions and disable/deprecate external caller examples.
- Inspect current callers and document the migration impact.
- Confirm artifacts are consumer-readable without triggering Runner execution.
- Verify log redaction and KIT transfer separately.
- Record commit, commands, test results, and remaining limitations.

Policy text alone is not technical enforcement. No workflow or integration is considered compliant until its actual behavior is tested.
