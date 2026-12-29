# Zenith Runner

Owner-authorized artifact production for the Runner repository's own software project.

Runner is **not** a general-purpose compute service, outsourced development service, or remote build worker for other repositories.

## Mission and task ownership

Runner produces completed, versioned artifacts for tasks that belong to the Runner project and are explicitly authorized by the Owner.

The intended task path is:

1. The Owner defines the requested outcome.
2. FACTORY records and routes the task.
3. COVEN evaluates authorization and finds a compliant execution method.
4. The Compliance Lock verifies the approved task scope before execution.
5. Runner builds and tests only Runner-owned source and project outputs.
6. KIT receives approved artifacts and redacted execution evidence through a separately authorized storage integration.

FACTORY/COVEN/KIT runtime integrations are not claimed to be active by this document. Until their contracts and security controls are implemented and verified, do not treat this sequence as an operational service.

## Prohibited use

Runner must not accept another repository's request to:

- Continue, fix, debug, develop, build, or test that repository's source code.
- Check out or execute another repository's project as a Runner task.
- Use Runner as free or shared GitHub-hosted compute.
- Trigger a new build, rebuild, or task on behalf of a repository consumer.
- Bypass Owner authorization, FACTORY admission, COVEN policy evaluation, or the Compliance Lock.

The current reusable workflow interface is restricted by the OIDC policy to Runner itself. External repository callers are not admitted. The former consumer workflow example is deprecated.

## Artifact distribution

Other repositories may request **already completed** artifacts. Distribution is a separate, read-only consumption flow and must verify:

- The artifact exists and is in an approved release state.
- Its source commit, version, build identity, and provenance are recorded.
- Its SHA-256 digest matches the stored manifest.
- The requester is authorized for that artifact and license.
- No new Runner execution is triggered by the request.

KIT is the intended central artifact/log archive. Runner must not hold Google Drive credentials. Storage transfer must use a narrow, authenticated integration when implemented. Until KIT intake is verified, do not claim that archive transfer or central log retention is operational.

## GitHub Actions compute boundary

GitHub-hosted compute used by Runner's own workflows is for Runner's own repository activities: build, test, security checks, and release preparation.

GitHub reusable workflows execute in the caller repository's context and do not transfer compute ownership or billing to the reusable-workflow repository. Runner does not offer its workflows as a service for other repositories. An artifact consumer downloads an existing artifact; it does not invoke Runner to create one.

## Logs and secrets

- Never commit run logs or generated private outputs to the Runner source repository.
- Redact secrets, tokens, private payloads, and environment values before exporting execution evidence.
- Send approved logs/artifacts to KIT only through a verified, least-privilege channel.
- GitHub Actions platform logs remain subject to GitHub's retention controls; exporting a copy to KIT does not remove those platform records.
- Do not claim that logs are centrally archived until the KIT transfer and integrity checks have passed.

## Current status

- Runner project-owned build and test workflows: present; exact current operational status must be verified per commit.
- OIDC caller allowlist: this policy change restricts it to Runner's own immutable repository identity.
- FACTORY/COVEN task admission: not yet connected or runtime-verified.
- KIT artifact/log intake: not yet connected or runtime-verified.
- External repository job intake: prohibited.
- Existing external consumer workflow example: deprecated.

Documentation describes the required boundary; workflow tests and control-plane review are required before claiming enforcement is complete.

## Growth-first task routing

See [Growth-First, Compliance-Adaptive Operating Amendment](docs/GROWTH_FIRST_COMPLIANCE_ADAPTATION.md). Every request receives intake and an adaptation attempt; routine compliant work proceeds without repeated approval prompts. Existing security, ownership, cost and Owner-reserved boundaries remain in force.
