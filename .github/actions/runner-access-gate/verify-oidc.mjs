import { createPublicKey, verify as verifySignature } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const JWKS_URL = "https://token.actions.githubusercontent.com/.well-known/jwks";
const MAX_TOKEN_LENGTH = 16_384;
const CLOCK_SKEW_SECONDS = 30;
const MAX_TOKEN_LIFETIME_SECONDS = 600;

function fail(message) {
  throw new Error(message);
}

function decodePart(value, label) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    fail(`Malformed OIDC token ${label}.`);
  }
  try {
    return Buffer.from(value, "base64url");
  } catch {
    fail(`Malformed OIDC token ${label}.`);
  }
}

function parseJsonPart(value, label) {
  let parsed;
  try {
    parsed = JSON.parse(decodePart(value, label).toString("utf8"));
  } catch {
    fail(`Malformed OIDC token ${label} JSON.`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    fail(`Invalid OIDC token ${label} object.`);
  }
  return parsed;
}

function validatePolicy(policy) {
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) {
    fail("Runner access policy is invalid.");
  }
  if (
    policy.schemaVersion !== 1 ||
    policy.issuer !== "https://token.actions.githubusercontent.com" ||
    !Array.isArray(policy.workflowRefPrefixes) ||
    policy.workflowRefPrefixes.length === 0 ||
    policy.workflowRefPrefixes.length > 4 ||
    policy.workflowRefPrefixes.some((prefix) =>
      typeof prefix !== "string" ||
      !/^znth8\/Runner\/\.github\/workflows\/runner-[a-z-]+\.yml@$/.test(prefix)
    ) ||
    !Array.isArray(policy.allowedActorIds) ||
    policy.allowedActorIds.length === 0 ||
    !Array.isArray(policy.allowedRepositories) ||
    policy.allowedRepositories.length === 0
  ) {
    fail("Runner access policy schema or trust anchors are invalid.");
  }

  const actorIds = new Set();
  for (const id of policy.allowedActorIds) {
    if (typeof id !== "string" || !/^\d+$/.test(id) || actorIds.has(id)) {
      fail("Runner actor allowlist is malformed.");
    }
    actorIds.add(id);
  }

  const repositories = new Map();
  for (const item of policy.allowedRepositories) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.repository !== "string" ||
      !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(item.repository) ||
      typeof item.repositoryId !== "string" ||
      !/^\d+$/.test(item.repositoryId) ||
      typeof item.repositoryOwner !== "string" ||
      typeof item.repositoryOwnerId !== "string" ||
      !/^\d+$/.test(item.repositoryOwnerId) ||
      typeof item.audience !== "string" ||
      item.audience !== `https://github.com/${item.repositoryOwner}` ||
      repositories.has(item.repositoryId)
    ) {
      fail("Runner repository allowlist is malformed.");
    }
    repositories.set(item.repositoryId, item);
  }

  return { actorIds, repositories };
}

async function loadSigningKey(kid, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(JWKS_URL, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    fail("GitHub OIDC signing-key service is unavailable.");
  }
  if (!response?.ok) {
    fail("GitHub OIDC signing-key lookup failed.");
  }

  let document;
  try {
    document = await response.json();
  } catch {
    fail("GitHub OIDC signing-key response is invalid.");
  }
  if (
    !document ||
    !Array.isArray(document.keys) ||
    document.keys.length === 0 ||
    document.keys.length > 32
  ) {
    fail("GitHub OIDC signing-key set is invalid.");
  }

  const jwk = document.keys.find((key) => key && key.kid === kid);
  if (
    !jwk ||
    jwk.kty !== "RSA" ||
    (jwk.use !== undefined && jwk.use !== "sig") ||
    (jwk.alg !== undefined && jwk.alg !== "RS256") ||
    typeof jwk.n !== "string" ||
    typeof jwk.e !== "string"
  ) {
    fail("GitHub OIDC signing key is unknown or unsupported.");
  }

  try {
    return createPublicKey({ key: jwk, format: "jwk" });
  } catch {
    fail("GitHub OIDC signing key could not be loaded.");
  }
}

function requiredText(claims, name) {
  const value = claims[name];
  if (typeof value !== "string" || value.length === 0 || value.length > 1024) {
    fail(`GitHub OIDC claim ${name} is missing or invalid.`);
  }
  return value;
}

function validateClaims(claims, policy, nowSeconds) {
  if (claims.iss !== policy.issuer) {
    fail("GitHub OIDC issuer mismatch.");
  }
  const exp = claims.exp;
  const nbf = claims.nbf;
  const iat = claims.iat;
  if (
    !Number.isSafeInteger(exp) ||
    !Number.isSafeInteger(nbf) ||
    !Number.isSafeInteger(iat) ||
    exp <= iat ||
    exp - iat > MAX_TOKEN_LIFETIME_SECONDS ||
    exp <= nowSeconds - CLOCK_SKEW_SECONDS ||
    nbf > nowSeconds + CLOCK_SKEW_SECONDS ||
    iat > nowSeconds + CLOCK_SKEW_SECONDS ||
    nowSeconds - iat > MAX_TOKEN_LIFETIME_SECONDS + CLOCK_SKEW_SECONDS
  ) {
    fail("GitHub OIDC token is expired or has invalid time bounds.");
  }

  const actorId = requiredText(claims, "actor_id");
  const repositoryId = requiredText(claims, "repository_id");
  const repository = requiredText(claims, "repository");
  const repositoryOwnerId = requiredText(claims, "repository_owner_id");
  const repositoryOwner = requiredText(claims, "repository_owner");
  const subject = requiredText(claims, "sub");
  const workflowRef = requiredText(claims, "workflow_ref");
  const jobWorkflowRef = requiredText(claims, "job_workflow_ref");
  const jti = requiredText(claims, "jti");
  requiredText(claims, "run_id");
  requiredText(claims, "event_name");
  requiredText(claims, "ref");

  const { actorIds, repositories } = validatePolicy(policy);
  if (!actorIds.has(actorId)) {
    fail("GitHub actor is not on the Runner allowlist.");
  }

  const allowedRepository = repositories.get(repositoryId);
  if (
    !allowedRepository ||
    allowedRepository.repository !== repository ||
    allowedRepository.repositoryOwner !== repositoryOwner ||
    allowedRepository.repositoryOwnerId !== repositoryOwnerId
  ) {
    fail("Caller repository is not on the Runner allowlist.");
  }
  if (claims.aud !== allowedRepository.audience) {
    fail("GitHub OIDC audience does not match the allowlisted repository owner.");
  }

  const [repositoryOwnerName, repositoryName] = repository.split("/");
  const acceptedSubjectPrefixes = [
    `repo:${repository}:`,
    `repo:${repositoryOwnerName}@${repositoryOwnerId}/${repositoryName}@${repositoryId}:`,
  ];
  if (
    !acceptedSubjectPrefixes.some((prefix) =>
      subject.toLowerCase().startsWith(prefix.toLowerCase())
    )
  ) {
    fail("GitHub OIDC subject does not bind the caller repository and immutable IDs.");
  }
  if (!workflowRef.startsWith(`${repository}/.github/workflows/`) || !workflowRef.includes("@refs/")) {
    fail("Caller workflow reference is invalid.");
  }
  const matchedWorkflowPrefix = policy.workflowRefPrefixes.find((prefix) =>
    jobWorkflowRef.startsWith(prefix)
  );
  if (!matchedWorkflowPrefix) {
    fail("The called workflow is not an allowlisted Runner reusable workflow.");
  }

  const calledWorkflowRef = jobWorkflowRef.slice(matchedWorkflowPrefix.length);
  const validCalledRef =
    /^refs\/heads\/[A-Za-z0-9._/-]+$/.test(calledWorkflowRef) ||
    /^refs\/tags\/[A-Za-z0-9._-]+$/.test(calledWorkflowRef) ||
    /^refs\/pull\/[1-9][0-9]*\/(?:merge|head)$/.test(calledWorkflowRef) ||
    /^[a-f0-9]{40}$/.test(calledWorkflowRef);
  if (!validCalledRef || calledWorkflowRef.includes("..")) {
    fail("The called Runner workflow ref is invalid.");
  }

  return {
    actorId,
    repository,
    repositoryId,
    repositoryOwnerId,
    runId: claims.run_id,
    tokenId: jti,
    jobWorkflowRef,
  };
}

export async function verifyGitHubOidcToken(
  token,
  policy,
  { fetchImpl = globalThis.fetch, nowSeconds = Math.floor(Date.now() / 1000) } = {},
) {
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    fail("GitHub OIDC token is missing or exceeds its size limit.");
  }
  if (typeof fetchImpl !== "function" || !Number.isSafeInteger(nowSeconds)) {
    fail("OIDC verifier configuration is invalid.");
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    fail("Malformed GitHub OIDC token.");
  }
  const header = parseJsonPart(parts[0], "header");
  const claims = parseJsonPart(parts[1], "claims");
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(header.kid)) {
    fail("Unsupported GitHub OIDC signature header.");
  }
  if (header.crit !== undefined) {
    fail("Critical OIDC token header extensions are not supported.");
  }

  const signingKey = await loadSigningKey(header.kid, fetchImpl);
  const signedContent = Buffer.from(`${parts[0]}.${parts[1]}`, "ascii");
  const signature = decodePart(parts[2], "signature");
  let signatureValid = false;
  try {
    signatureValid = verifySignature("RSA-SHA256", signedContent, signingKey, signature);
  } catch {
    signatureValid = false;
  }
  if (!signatureValid) {
    fail("GitHub OIDC token signature is invalid.");
  }

  return validateClaims(claims, policy, nowSeconds);
}

export async function requestGitHubOidcToken(
  audience = undefined,
  { env = process.env, fetchImpl = globalThis.fetch } = {},
) {
  const requestUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const requestToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (
    typeof requestUrl !== "string" ||
    typeof requestToken !== "string" ||
    requestToken.length === 0 ||
    typeof fetchImpl !== "function"
  ) {
    fail("GitHub Actions did not grant OIDC token access; caller must set id-token: write.");
  }

  let url;
  try {
    url = new URL(requestUrl);
  } catch {
    fail("GitHub Actions OIDC request URL is invalid.");
  }
  if (url.protocol !== "https:") {
    fail("GitHub Actions OIDC request endpoint must use HTTPS.");
  }
  if (audience !== undefined) {
    if (typeof audience !== "string" || audience.length === 0 || audience.length > 1024) {
      fail("Requested OIDC audience is invalid.");
    }
    url.searchParams.set("audience", audience);
  }

  let response;
  try {
    response = await fetchImpl(url, {
      headers: {
        authorization: `Bearer ${requestToken}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    fail("GitHub Actions OIDC token request failed.");
  }
  if (!response?.ok) {
    let providerCode = "unavailable";
    try {
      const errorPayload = await response.json();
      if (
        errorPayload &&
        typeof errorPayload === "object" &&
        typeof errorPayload.errorMessage === "string" &&
        /^[A-Za-z0-9 .,_'-]{1,160}$/.test(errorPayload.errorMessage)
      ) {
        providerCode = errorPayload.errorMessage;
      }
    } catch {
      // Do not log raw provider response bodies or credentials.
    }
    fail(
      `GitHub Actions OIDC token request was denied (HTTP ${response?.status ?? "unknown"}, code=${providerCode}).`,
    );
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    fail("GitHub Actions OIDC token response is invalid.");
  }
  if (!payload || typeof payload.value !== "string" || payload.value.length > MAX_TOKEN_LENGTH) {
    fail("GitHub Actions returned an invalid OIDC token.");
  }
  return payload.value;
}

async function main() {
  const policyPath = fileURLToPath(new URL("./access-policy.json", import.meta.url));
  let policy;
  try {
    policy = JSON.parse(await readFile(policyPath, "utf8"));
  } catch {
    fail("Trusted Runner access policy could not be loaded.");
  }
  validatePolicy(policy);
  const token = await requestGitHubOidcToken();
  const identity = await verifyGitHubOidcToken(token, policy);
  console.log(
    `Runner access gate: allowed actor_id=${identity.actorId} repository_id=${identity.repositoryId} run_id=${identity.runId}`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(`Runner access gate denied: ${error.message}`);
    process.exitCode = 1;
  });
}
