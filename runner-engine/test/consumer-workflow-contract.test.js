import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const reusableWorkflow=await readFile(new URL("../../.github/workflows/runner-build.yml",import.meta.url),"utf8");
const consumerWorkflow=await readFile(new URL("../consumer-workflow.example.yml",import.meta.url),"utf8");

test("cross-repository consumer build example is explicitly deprecated and inert",()=>{
 assert.match(consumerWorkflow,/^# DEPRECATED/m);
 assert.match(consumerWorkflow,/must not call Runner to build, test, debug, or continue/m);
 assert.match(consumerWorkflow,/already completed, approved artifacts/m);
 assert.doesNotMatch(consumerWorkflow,/^on:|workflow_dispatch:|repository_dispatch:|uses:\s*znth8\/Runner/i);
 assert.doesNotMatch(consumerWorkflow,/id-token:\s*write|build-command:|test-command:/);
});

test("Runner reusable build workflow remains restricted to Runner-only OIDC admission",()=>{
 assert.match(reusableWorkflow,/runs-on:\s*ubuntu-latest/);
 assert.match(reusableWorkflow,/runner-access-gate/);
 assert.match(reusableWorkflow,/permissions:/);
 assert.doesNotMatch(reusableWorkflow,/self-hosted|kit-host-/);
});

test("Runner build workflow and consumer guidance preserve artifact-only boundary",()=>{
 assert.match(reusableWorkflow,/workflow_call:/);
 assert.match(reusableWorkflow,/runner-access-gate/);
 assert.match(consumerWorkflow,/DEPRECATED/);
});
