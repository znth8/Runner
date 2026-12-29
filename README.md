# Zenith Runner

Standalone Runner engine for the Zenith organization. Source repository is public; execution credentials and operational usage data must remain private.

The engine implementation is being migrated from the KIT runner-engine package. No production host or GitHub App credentials are embedded in this repository.

## Execution architecture

The repository contains the standalone Runner engine and host deployment package. The host daemon provisions a short-lived, repository-scoped Docker worker on demand for each queued private-repository job. The actual build/test command runs inside that ephemeral worker on the Runner host—not on a GitHub-hosted runner in the private repository. Each worker is uniquely labeled and accepts at most one job; idle repositories use zero workers. Workflow history and artifacts remain in the private repository.

The Runner Engine CI workflow uses temporary GitHub-hosted compute only to build and test this public source repository. Private-repository build jobs must use the self-hosted Runner worker contract; there is no hosted-compute fallback in the Runner execution path.

## Current activation status

- Engine source, queue, dispatcher, Docker worker provider, daemon, CLI, and deployment templates are present.
- Build and automated tests run in GitHub Actions.
- The host-side CLI can enqueue and inspect jobs; repository-scoped idempotency is supported.
- A dedicated Linux/Docker host, GitHub App installation and credentials, host firewall validation, and a real private-repository worker acceptance test are not provisioned here.
- A signed GitHub App push-webhook intake is implemented but disabled until the Owner configures its immutable repository/organization policy, webhook secret, Members: read permission, and HTTPS tunnel. The webhook only queues work; actual build/test execution uses the self-hosted Runner worker on the Runner host.
