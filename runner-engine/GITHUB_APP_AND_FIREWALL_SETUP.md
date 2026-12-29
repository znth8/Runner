# KIT Runner — GitHub App and Host Firewall Setup

Status: integration-ready preparation; live registration is blocked until the repository Owner installs a GitHub App and configures the host firewall.

## 1. GitHub App (recommended; do not use a personal access token)

Create a dedicated GitHub App named `KIT Runner` and install it only on repositories that will host ephemeral KIT runners. For the first controlled test, install it only on `znthapex/kit`.

Configure repository permissions:
- **Administration: Read and write** — required by GitHub's repository Actions runner registration-token, removal-token, runner-list, and runner-delete endpoints.
- **Actions: Read and write** — required by the daemon dispatcher to trigger allowlisted `workflow_dispatch` workflows, inspect workflow runs, cancel jobs, and list run artifacts.
- No Contents, Workflows, Secrets, Organization, Members, or Account permissions are required by the current integration. The consumer workflow itself runs with its own declared `GITHUB_TOKEN` permissions.
- Subscribe to no webhook events unless a separately reviewed feature needs them.
- Do not grant organization-wide installation access for this initial test.

Record the App ID and installation ID for `znthapex/kit`. Generate a private key once and store it directly in the host secret store. Never commit it, paste it into an issue/chat, put it in a container image, or print it in logs.

The implementation in `github.js`:
- Signs short-lived App JWTs (10-minute lifetime).
- Exchanges them for repository-scoped installation tokens.
- Requests only the single Administration permission needed by the requested API operation.
- Caches installation tokens only until shortly before their expiry.
- Requests short-lived registration/removal tokens from GitHub on demand.
- Uses HTTPS, rejects redirects, and bounds request timeouts.

## 2. Host-side secret and installation configuration

On the trusted Linux runner host, create a root-owned configuration directory and files. Use a secret manager or protected host file; do not use GitHub Actions repository secrets as a substitute for the host's runtime secret store.

Example layout:
- `/etc/kit-runner/runner.env` — non-secret App ID and paths only.
- `/etc/kit-runner/github-app.pem` — App private key, mode 0400, root-owned.
- `/etc/kit-runner/installations.json` — repository-to-installation-ID map, mode 0400, root-owned.
- `/etc/kit-runner/runner-targets.json` — explicit repository allowlist, mode 0400, root-owned.
- `/var/lib/kit-runner` — queue/state, root-owned and service-only.
- `/var/log/kit-runner` — audit logs, root-owned and service-only.

Example commands (run on the host as an administrator; adapt the service account before use):
```sh
sudo install -d -o root -g root -m 0700 /etc/kit-runner
sudo install -d -o root -g root -m 0750 /var/lib/kit-runner /var/log/kit-runner
sudo install -o root -g root -m 0400 /secure/source/github-app.pem /etc/kit-runner/github-app.pem
sudo install -o root -g root -m 0400 /secure/source/installations.json /etc/kit-runner/installations.json
```

Do not place private key material in `runner.env`, command-line arguments, job envelopes, Docker environment variables, or workflow artifacts. The host-side `privateKeyProvider` must read the protected file/secret manager only when signing an App JWT. The `installationIdProvider` must reject repositories not explicitly present in the installation map and runner-target allowlist.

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
4. Verify the installation is scoped to the exact repository.
5. Request a registration token immediately before provisioning; never persist it.
6. Provision one ephemeral runner with a unique name and only approved labels.
7. Confirm it appears in the repository's Actions runner list and is online.
8. Dispatch one harmless, non-production test job with no secrets and no privileged steps.
9. Confirm the runner deregisters after its one job, then confirm its container and workspace volume are removed.
10. Verify gateway logs contain no credentials and confirm denied destinations remain denied.

## 5. Stop conditions

Fail closed when the App is not installed, installation/repository mapping is missing, the requested repository is not explicitly allowlisted, a token is expired/invalid, the host firewall cannot be verified, free compute/quota is unknown, or the requested job requires paid compute. Do not enable billing or use paid fallback.

## 6. Owner-only actions still required

- Create the GitHub App and install it only on `znthapex/kit` (or another explicitly approved test repository).
- Supply App ID and installation ID to the trusted host operator.
- Place the private key directly into the host secret manager/protected file; do not send it to ChatGPT.
- Identify the dedicated Linux host and its firewall backend/topology so host-specific firewall rules can be reviewed safely.
- Approve the first real runner registration and harmless test job after the above checks pass.

Until those actions are completed, live GitHub registration and host-firewall enforcement remain **BLOCKED**. Unit tests and isolated Docker smoke tests do not prove production host firewall enforcement or successful live registration.
