import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";

import {
  requestGitHubOidcToken,
  verifyGitHubOidcToken,
} from "../verify-oidc.mjs";
import policy from "../access-policy.json" with { type: "json" };

const nowSeconds = 1_800_000_000;
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicJwk = {
  ...publicKey.export({ format: "jwk" }),
  kid: "test-github-key",
  use: "sig",
  alg: "RS256",
};

function makeClaims(overrides = {}) {
  return {
    iss: policy.issuer,
    aud: "https://github.com/znth8",
    exp: nowSeconds + 300,
    nbf: nowSeconds - 10,
    iat: nowSeconds - 10,
    jti: "test-token-id-0001",
    sub: "repo:znth8/Runner:ref:refs/heads/runner/oidc-access-gate-v1",
    repository: "znth8/Runner",
    repository_owner: "znth8",
    repository_owner_id: "194587145",
    repository_id: "1515873596",
    actor: "znth8",
    actor_id: "194587145",
    workflow: "Runner Reusable Workflow Self-Test",
    workflow_ref:
      "znth8/Runner/.github/workflows/runner-selftest.yml@refs/heads/runner/oidc-access-gate-v1",
    job_workflow_ref:
      "znth8/Runner/.github/workflows/runner-build.yml@refs/heads/runner/oidc-access-gate-v1",
    event_name: "push",
    ref: "refs/heads/runner/oidc-access-gate-v1",
    run_id: "42",
    ...overrides,
  };
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function makeToken(claimOverrides = {}, { signingKey = privateKey, kid = "test-github-key" } = {}) {
  const header = encode({ alg: "RS256", typ: "JWT", kid });
  const claims = encode(makeClaims(claimOverrides));
  const content = `${header}.${claims}`;
  const signature = sign("RSA-SHA256", Buffer.from(content, "ascii"), signingKey).toString("base64url");
  return `${content}.${signature}`;
}

function jwksFetch(document = { keys: [publicJwk] }) {
  return async (url) => {
    assert.equal(String(url), "https://token.actions.githubusercontent.com/.well-known/jwks");
    return new Response(JSON.stringify(document), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}

async function mustReject(claimOverrides, pattern) {
  const token = makeToken(claimOverrides);
  await assert.rejects(
    () => verifyGitHubOidcToken(token, policy, { fetchImpl: jwksFetch(), nowSeconds }),
    pattern,
  );
}

test("accepts a GitHub-signed token for an allowlisted actor, repository and called workflow", async () => {
  const result = await verifyGitHubOidcToken(makeToken(), policy, {
    fetchImpl: jwksFetch(),
    nowSeconds,
  });
  assert.equal(result.actorId, "194587145");
  assert.equal(result.repository, "znth8/Runner");
  assert.equal(result.repositoryId, "1515873596");
});



test("rejects every previously allowlisted external repository", async () => {
  const externalRepositories = [
    {
      repository: "znthapex/coven",
      repository_owner: "znthapex",
      repository_owner_id: "372319149",
      repository_id: "1513940625",
      aud: "https://github.com/znthapex",
    },
    {
      repository: "znthapex/kit",
      repository_owner: "znthapex",
      repository_owner_id: "372319149",
      repository_id: "1506472811",
      aud: "https://github.com/znthapex",
    },
    {
      repository: "ZenithSovereign/zenith",
      repository_owner: "ZenithSovereign",
      repository_owner_id: "373873645",
      repository_id: "1476522815",
      aud: "https://github.com/ZenithSovereign",
    },
    {
      repository: "znth8/labrun",
      repository_owner: "znth8",
      repository_owner_id: "194587145",
      repository_id: "1515991158",
      aud: "https://github.com/znth8",
    },
    {
      repository: "znths/ops",
      repository_owner: "znths",
      repository_owner_id: "372335818",
      repository_id: "1505659347",
      aud: "https://github.com/znths",
    },
    {
      repository: "znths/factory",
      repository_owner: "znths",
      repository_owner_id: "372335818",
      repository_id: "1506367773",
      aud: "https://github.com/znths",
    },
    {
      repository: "znths/hub",
      repository_owner: "znths",
      repository_owner_id: "372335818",
      repository_id: "1506403973",
      aud: "https://github.com/znths",
    },
  ];;

  for (const item of externalRepositories) {
    await mustReject({
      ...item,
      sub: `repo:${item.repository}:ref:refs/heads/main`,
      workflow_ref: `${item.repository}/.github/workflows/runner-build.yml@refs/heads/main`,
    }, /repository is not on the Runner allowlist/);
  }
});

test("rejects an unknown actor even when the repository is allowlisted", async () => {
  await mustReject({ actor_id: "999999999" }, /actor is not on the Runner allowlist/);
});

test("rejects a repository outside the closed allowlist", async () => {
  await mustReject({
    repository: "someone/other",
    repository_owner: "someone",
    repository_owner_id: "123456",
    repository_id: "987654",
    sub: "repo:someone/other:ref:refs/heads/main",
    workflow_ref: "someone/other/.github/workflows/build.yml@refs/heads/main",
  }, /repository is not on the Runner allowlist/);
});

test("rejects mismatched repository name for an allowlisted immutable repository ID", async () => {
  await mustReject({
    repository: "znth8/Other",
    sub: "repo:znth8/Other:ref:refs/heads/main",
    workflow_ref: "znth8/Other/.github/workflows/build.yml@refs/heads/main",
  }, /repository is not on the Runner allowlist/);
});

test("rejects a repository owner ID mismatch", async () => {
  await mustReject({ repository_owner_id: "999999999" }, /repository is not on the Runner allowlist/);
});


test("accepts the access-only workflow when called inside the Runner repository", async () => {
  const token = makeToken({
    job_workflow_ref:
      "znth8/Runner/.github/workflows/runner-access-check.yml@refs/heads/runner/oidc-access-gate-final-v2",
  });
  const result = await verifyGitHubOidcToken(token, policy, {
    fetchImpl: jwksFetch(),
    nowSeconds,
  });
  assert.equal(result.repositoryId, "1515873596");
});

test("rejects a caller-controlled or unrelated workflow instead of the trusted reusable workflow", async () => {
  await mustReject({
    job_workflow_ref: "evil/fork/.github/workflows/runner-build.yml@refs/heads/main",
  }, /not an allowlisted Runner reusable workflow/);
});

test("rejects a workflow reference that is not in the caller repository", async () => {
  await mustReject({
    workflow_ref: "evil/fork/.github/workflows/build.yml@refs/heads/main",
  }, /Caller workflow reference is invalid/);
});


test("matches the OIDC subject without relying on repository-name casing", async () => {
  const token = makeToken({
    sub: "repo:ZNTH8/runner:ref:refs/heads/main",
  });
  const result = await verifyGitHubOidcToken(token, policy, {
    fetchImpl: jwksFetch(),
    nowSeconds,
  });
  assert.equal(result.repositoryId, "1515873596");
});


test("accepts GitHub's repository-ID-bound OIDC subject format", async () => {
  const token = makeToken({
    sub: "repo:znth8@194587145/Runner@1515873596:ref:refs/heads/main",
  });
  const result = await verifyGitHubOidcToken(token, policy, {
    fetchImpl: jwksFetch(),
    nowSeconds,
  });
  assert.equal(result.repositoryId, "1515873596");
});

test("rejects a repository-ID-bound subject with a mismatched owner or repository ID", async () => {
  await mustReject({
    sub: "repo:znth8@999999999/Runner@1515873596:ref:refs/heads/main",
  }, /subject does not bind/);
  await mustReject({
    sub: "repo:znth8@194587145/Runner@999999999:ref:refs/heads/main",
  }, /subject does not bind/);
});

test("rejects a subject that does not bind the caller repository", async () => {
  await mustReject({ sub: "repo:someone/else:ref:refs/heads/main" }, /subject does not bind/);
});

test("rejects issuer and audience mismatches", async () => {
  await mustReject({ iss: "https://evil.example" }, /issuer mismatch/);
  await mustReject({ aud: "https://github.com/other" }, /audience does not match/);
});

test("rejects expired, not-yet-valid and future-issued tokens", async () => {
  await mustReject({ exp: nowSeconds - 60 }, /time bounds/);
  await mustReject({ nbf: nowSeconds + 120 }, /time bounds/);
  await mustReject({ iat: nowSeconds + 120 }, /time bounds/);
});

test("rejects a token whose declared lifetime exceeds the bound", async () => {
  await mustReject({ exp: nowSeconds + 900 }, /time bounds/);
});

test("accepts GitHub pull request merge refs for the Runner-owned reusable workflow", async () => {
  const token = makeToken({
    workflow_ref:
      "znth8/Runner/.github/workflows/runner-selftest.yml@refs/pull/8/merge",
    job_workflow_ref:
      "znth8/Runner/.github/workflows/runner-build.yml@refs/pull/8/merge",
    ref: "refs/pull/8/merge",
    event_name: "pull_request",
  });
  const result = await verifyGitHubOidcToken(token, policy, {
    fetchImpl: jwksFetch(),
    nowSeconds,
  });
  assert.equal(result.repositoryId, "1515873596");
});

test("rejects malformed pull request workflow refs", async () => {
  await mustReject({
    job_workflow_ref:
      "znth8/Runner/.github/workflows/runner-build.yml@refs/pull/0/merge",
  }, /called Runner workflow ref is invalid/);
});

test("rejects an invalid called-workflow ref", async () => {
  await mustReject({
    job_workflow_ref:
      "znth8/Runner/.github/workflows/runner-build.yml@refs/heads/../attacker",
  }, /called Runner workflow ref is invalid/);
});

test("rejects a modified token signature", async () => {
  const token = makeToken();
  const parts = token.split(".");
  parts[2] = Buffer.alloc(256, 7).toString("base64url");
  await assert.rejects(
    () => verifyGitHubOidcToken(parts.join("."), policy, { fetchImpl: jwksFetch(), nowSeconds }),
    /signature is invalid/,
  );
});

test("rejects an unknown signing key ID", async () => {
  const token = makeToken({}, { kid: "unknown-key" });
  await assert.rejects(
    () => verifyGitHubOidcToken(token, policy, { fetchImpl: jwksFetch(), nowSeconds }),
    /signing key is unknown/,
  );
});

test("fails closed if GitHub's signing-key endpoint is unavailable", async () => {
  await assert.rejects(
    () => verifyGitHubOidcToken(makeToken(), policy, {
      fetchImpl: async () => { throw new Error("offline"); },
      nowSeconds,
    }),
    /signing-key service is unavailable/,
  );
});

test("rejects malformed tokens before making network requests", async () => {
  let fetchCalled = false;
  await assert.rejects(
    () => verifyGitHubOidcToken("not-a-jwt", policy, {
      fetchImpl: async () => { fetchCalled = true; },
      nowSeconds,
    }),
    /Malformed GitHub OIDC token/,
  );
  assert.equal(fetchCalled, false);
});

test("requests an OIDC token only from GitHub's injected Actions endpoint", async () => {
  let requested;
  const value = "header.payload.signature";
  const result = await requestGitHubOidcToken(undefined, {
    env: {
      ACTIONS_ID_TOKEN_REQUEST_URL: "https://actions.example/token?apiVersion=2",
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "ephemeral-request-token",
    },
    fetchImpl: async (url, options) => {
      requested = { url: new URL(url), options };
      return new Response(JSON.stringify({ value }), { status: 200 });
    },
  });
  assert.equal(result, value);
  assert.equal(requested.url.searchParams.has("audience"), false);
  assert.equal(requested.options.headers.authorization, "Bearer ephemeral-request-token");
});

test("fails closed when the caller has not granted id-token permission", async () => {
  await assert.rejects(
    () => requestGitHubOidcToken(undefined, { env: {}, fetchImpl: async () => new Response("{}") }),
    /id-token: write/,
  );
});



test("accepts a reusable Runner workflow pinned to an immutable commit SHA", async () => {
  const pinnedSha = "92e5254a8acef13638f8efc76b4514c920450caa";
  const token = makeToken({
    job_workflow_ref:
      `znth8/Runner/.github/workflows/runner-build.yml@${pinnedSha}`,
  });
  const result = await verifyGitHubOidcToken(token, policy, {
    fetchImpl: jwksFetch(),
    nowSeconds,
  });
  assert.equal(result.repositoryId, "1515873596");
  assert.equal(result.jobWorkflowRef.endsWith(pinnedSha), true);
});
