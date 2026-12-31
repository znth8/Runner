import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const manifest = JSON.parse(await readFile(new URL("../../capability.json", import.meta.url), "utf8"));

test("Runner capability manifest is repository-local and public-safe", () => {
  assert.equal(manifest.repository, "znth8/Runner");
  assert.equal(manifest.visibility, "public");
  assert.equal(manifest.execution_scope, "repository_local");
  assert.equal(manifest.external_intake_enabled, false);
  assert.equal(manifest.security.remote_dispatch, false);
  assert.equal(manifest.security.cross_repository_checkout, false);
});

test("Runner capabilities are unique and have source evidence", () => {
  const ids = manifest.capabilities.map((item) => item.id);
  assert.ok(ids.length > 0);
  assert.equal(new Set(ids).size, ids.length);
  for (const item of manifest.capabilities) {
    assert.ok(item.description);
    assert.ok(item.evidence.length > 0);
    assert.ok(item.service_modes.includes("native"));
    assert.ok(item.service_modes.includes("universal"));
  }
});
