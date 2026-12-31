# Zenith Runner

Part of the public research ecosystem. Focus: software systems, build/runtime engineering, developer tooling, automation, reproducible execution, testing, performance and reliability. See [Research Specialization](RESEARCH_SPECIALIZATION.md).

Runner leads general systems engineering, but accepts only Owner-authorized work belonging to the Runner repository. External coordination and remote task dispatch are not connected or operationally verified. Any future request route must not replace Owner authorization.

Owner-authorized artifact production for the Runner repository's own software project.

Runner is **not** a general-purpose compute service, outsourced development service, or remote build worker for other repositories.

## Mission and task ownership

Runner produces completed, versioned artifacts for tasks that belong to the Runner project and are explicitly authorized by the Owner.

The task path is limited to Owner authorization, local scope validation, and Runner-owned build/test activity. No external task admission, credential sharing, remote dispatch, or central archive integration is claimed as operational.

## Prohibited use

Runner must not:
- Continue, fix, debug, develop, build, or test another repository's source code.
- Check out or execute another repository's project as a Runner task.
- Operate as free or shared GitHub-hosted compute.
- Trigger a new build, rebuild, or task on behalf of a repository consumer.
- Bypass Owner authorization, local policy checks, or the Compliance Lock.

The current reusable workflow interface is restricted to Runner itself. External repository callers are not admitted. The former consumer workflow example is deprecated.

## Artifact distribution

Distribution of already completed artifacts is separate from execution. Any future transfer must verify approved release state, source commit, version, provenance, checksum, requester authorization and license. A read-only artifact consumer must never trigger new Runner execution.

No central archive transfer or central log retention is claimed as operational. Runner must not store broad third-party storage credentials.

## GitHub Actions compute boundary

GitHub-hosted compute used by Runner's own workflows is for Runner's own repository activities: build, test, security checks, and release preparation.

GitHub reusable workflows execute in the caller repository's context and do not transfer compute ownership or billing to the reusable-workflow repository. Runner does not offer its workflows as a service for other repositories. An artifact consumer downloads an existing artifact; it does not invoke Runner to create one.

## Logs and secrets

- Never commit run logs or generated private outputs to the Runner source repository.
- Redact secrets, tokens, private payloads, and environment values before exporting execution evidence.
- Use only a separately authorized, least-privilege archive channel if one is approved and verified.
- GitHub Actions platform logs remain subject to GitHub's retention controls.
- Do not claim that logs are centrally archived unless transfer and integrity checks have passed.

## Current status

- Runner project-owned build and test workflows: present; exact current operational status must be verified per commit.
- External repository job intake: prohibited.
- Central archive/log intake: not connected or runtime-verified.
- Existing external consumer workflow example: deprecated.

Documentation describes the required boundary; workflow tests and control-plane review are required before claiming enforcement is complete.

## Growth-first task routing

Every request receives local intake and a compliance/adaptation attempt. Routine compliant work proceeds within the Runner repository's own mandate. Existing security, ownership, cost and Owner-reserved boundaries remain in force.


## Public capability manifest

See [capability.json](capability.json) for the declared Runner capabilities, evidence status, repository-local execution limits, and public-safe service scope. The manifest does not enable external task intake or cross-repository execution.
