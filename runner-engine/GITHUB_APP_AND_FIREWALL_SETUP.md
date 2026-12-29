# KIT Runner — GitHub App and Host Firewall Setup

Status: integration-ready preparation; live registration is blocked until the repository Owner installs a GitHub App and configures the host firewall.

## 1. GitHub App (recommended; do not use a personal access token)

Create a dedicated GitHub App named `KIT Runner` and install it on the organization that owns the private repositories to be executed. Select only the intended private repositories in the installation. The Members permission is organization-level; do not install the App on unrelated organizations.

Configure repository permissions:
- **Administration: Read and write** — required by GitHub's repository Actions runner registration-token, removal-token, runner-list, and runner-delete endpoints.
- **Actions: Read and write** — required by the daemon dispatcher to trigger allowlisted `workflow_dispatch` workflows, inspect workflow runs, cancel jobs, and list run artifacts.
- **Members: Read** (organization permission) — required to verify that a push sender is an active organization member or admin before work enters the Runner queue.
- No Contents, Workflows, Secrets, or Account permissions are required. The private-repository consumer workflow itself runs with only its own declared `GITHUB_TOKEN` permissions.
- Subscribe to the **Push** webhook event only for the private repositories that should automatically enqueue builds.
- Do not grant organization-wide installation access for this initial test.

Record the App ID and the organization installation ID for each allowlisted private repository. Configure the App webhook URL as `https://YOUR_RUNNER_HOSTNAME/github/webhook`, set a random webhook secret of at least 32 bytes, and subscribe only to Push events. Generate the App private key and webhook secret once each; store both directly in the protected host secret store. Never commit them, paste them into an issue/chat, put them in a container image, or print them in logs.

The implementation in `github.js`:
- Signs short-lived App JWTs (10-minute lifetime).
- Exchanges them for narrowly scoped installation tokens.
- Uses repository-scoped Administration/Actions tokens for runner lifecycle and workflow dispatch.
- Uses a Members: read-only token with no repository grant for organization membership checks.
- Caches installation tokens only until shortly before their expiry.
- Requests short-lived registration/removal tokens from GitHub on demand.
- Uses HTTPS, rejects redirects, and bounds request timeouts.

The webhook listener binds to `127.0.0.1` on port `8787` by default. Put a Cloudflare Tunnel or another reviewed HTTPS reverse proxy in front of that local listener. Do not open the Node listener directly to the public internet.

## 2. Host-side secret and installation configuration

On the trusted Linux runner host, create a root-owned configuration directory and files. Use a secret manager or protected host file; do not use GitHub Actions repository secrets as a substitute for the host's runtime secret store.

Example layout:
- `/etc/kit-runner/runner.env` — non-secret App ID and paths only.
- `/etc/kit-runner/github-app.pem` — App private key, mode 0440, root-owned and readable only by the `kitrunner` group.
- `/etc/kit-runner/installations.json` — repository-to-installation-ID map, mode 0440, root-owned and readable only by the `kitrunner` group.
- `/etc/kit-runner/runner-targets.json` — explicit repository allowlist, mode 0440, root-owned and readable only by the `kitrunner` group.
- `/etc/kit-runner/webhook-policy.json` — immutable repository/organization IDs, allowed push refs, roles and workflow names, mode 0440, root-owned and readable only by `kitrunner`.
- `/etc/kit-runner/github-webhook-secret` — GitHub App webhook secret, mode 0440, root-owned and readable only by `kitrunner`.
- `/var/lib/kit-runner` — queue/state, root-owned and service-only.
- `/var/log/kit-runner` — audit logs, root-owned and service-only.

Example commands (run on the host as an administrator; adapt the service account before use):
```sh
sudo install -d -o root -g kitrunner -m 0750 /etc/kit-runner
sudo install -d -o kitrunner -g kitrunner -m 0700 /var/lib/kit-runner /var/log/kit-runner
sudo install -o root -g kitrunner -m 0440 /secure/source/github-app.pem /etc/kit-runner/github-app.pem
sudo install -o root -g kitrunner -m 0440 /secure/source/installations.json /etc/kit-runner/installations.json
sudo install -o root -g kitrunner -m 0440 /secure/source/webhook-policy.json /etc/kit-runner/webhook-policy.json
sudo install -o root -g kitrunner -m 0440 /secure/source/github-webhook-secret /etc/kit-runner/github-webhook-secret
```

Do not place private key material in `runner.env`, command-line arguments, job envelopes, Docker environment variables, or workflow artifacts. The host-side `privateKeyProvider` must read the protected file/secret manager only when signing an App JWT. The `installationIdProvider` must reject repositories not explicitly present in the installation map and runner-target allowlist. The optional webhook policy must pin immutable repository and organization IDs, approved workflow file, and exact push refs. Copy `deploy/webhook-policy.example.json` to the protected host config and replace every example identity with verified GitHub IDs.

## 3. Required host firewall boundary

The Docker egress gateway is an application-layer allowlist, not a replacement for host firewall policy. Before starting any runner, the host operator must verify:
- Docker daemon access is restricted to the KIT service account / trusted administrators.
- The runner network is Docker `--internal`; the runner has no direct external route.
- Only the gateway is attached to an egress-capable network.
- Host forwarding policy prevents unrelated containers from using the gateway or bypassing the KIT-managed internal network.
- The gateway is not published to host/public interfaces.
- Host outbound policy permits DNS and HTTPS only as required by the gateway's explicit hostname allowlist.
- IPv4 and IPv6 forwarding/filter policies are both reviewed; disable unused IPv6 forwarding rather than leaving an unfiltered path.
- Docker daemon firewall rules are reviewed after every Docker upgrade because Docker may manage iptables/nftables chains itself.
- No privileged containers, host network mode, host PID mode, host filesystem mounts, Docker socket mounts, or added capabilities are allowed for jobs.

Do not blindly apply a generic iptables/nftables flush or replace rules on a shared host. That can disconnect the machine or weaken other workloads. Firewall rules must be authored for the actual host OS, firewall backend, interface topology, and Docker version, then reviewed and applied by its administrator.

## 4. Minimal integration sequence

1. Build both images using `host-build.sh` on a dedicated Linux host.
2. Review Docker daemon and host firewall state before enabling the service.
3. Load App ID, installation mapping, and private key through trusted host-side providers.
4. Verify the App is installed on the owning organization with only the intended private repositories, Administration: write, Actions: write, and Members: read.
5. Configure the Push webhook at the HTTPS tunnel URL and store its secret in the protected host file.
6. Verify the webhook policy's immutable repository ID, organization ID, installation ID mapping, allowed role list, exact refs, and workflow filename.
7. Request a registration token immediately before provisioning; never persist it.
8. Provision one ephemeral Runner worker with a unique name and per-worker label.
9. Push a harmless commit to an allowlisted branch as an active organization member; confirm the signed webhook is accepted and the host queue receives one job.
10. Confirm the dispatched workflow's first step reports `RUNNER_ENVIRONMENT=self-hosted` and the Runner-managed ephemeral worker name. Confirm it completes on the Runner host and the worker/container/volume are removed.
11. Verify a public repo, unapproved branch, non-member sender, wrong installation ID and invalid webhook signature are rejected. Verify gateway logs contain no credentials and denied destinations remain denied.

## 5. Stop conditions

Fail closed when the App is not installed, installation/repository mapping is missing, the requested repository is not explicitly allowlisted, a token is expired/invalid, the host firewall cannot be verified, free compute/quota is unknown, or the requested job requires paid compute. Do not enable billing or use paid fallback.

## 6. Owner-only actions still required

- Create or update the GitHub App and install it on the organization that owns the approved private repositories, selecting only those repositories. Grant Administration: write, Actions: write, and Members: read.
- Configure the App's HTTPS Push webhook URL and random webhook secret; subscribe only to Push events.
- Supply the App ID, per-repository installation ID mapping, immutable repository/organization IDs, and approved refs/workflow policy to the trusted host operator.
- Place the App private key and webhook secret directly into the protected host files; do not send them to ChatGPT.
- Identify the dedicated Linux host and its firewall backend/topology so host-specific firewall rules and the HTTPS tunnel can be reviewed safely.
- Approve the first harmless push-webhook acceptance test and real Runner registration after the above checks pass.

Until those actions are completed and a dedicated Linux/Docker host is online, live webhook intake, GitHub runner registration, and host-firewall enforcement remain **BLOCKED**. Unit tests and isolated Docker smoke tests do not prove production host firewall enforcement or successful live registration.
