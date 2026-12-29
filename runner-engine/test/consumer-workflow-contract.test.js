import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const reusableWorkflow=await readFile(new URL("../../.github/workflows/runner-build.yml",import.meta.url),"utf8");
const consumerWorkflow=await readFile(new URL("../consumer-workflow.example.yml",import.meta.url),"utf8");

test("private repository requests a build through a manual GitHub Actions dispatch",()=>{
 assert.match(consumerWorkflow,/^on:\n  workflow_dispatch:/m);
 assert.match(consumerWorkflow,/uses:\s*znth8\/Runner\/\.github\/workflows\/runner-build\.yml@main/);
 assert.match(consumerWorkflow,/id-token:\s*write/);
 assert.match(consumerWorkflow,/artifact_path:\s*\$\{\{\s*inputs\.artifact_path\s*\}\}/);
 assert.doesNotMatch(consumerWorkflow,/runs-on:|actions\/checkout|kit_job_id|kit_runner_label/);
});

test("the shared build workflow uses GitHub-hosted compute and checks caller identity",()=>{
 assert.match(reusableWorkflow,/runs-on:\s*ubuntu-latest/);
 assert.match(reusableWorkflow,/runner-access-gate/);
 assert.doesNotMatch(reusableWorkflow,/self-hosted|kit-host-/);
});

test("the consumer does not need external runner infrastructure or credentials",()=>{
 assert.doesNotMatch(consumerWorkflow,/webhook|docker|registration.token|github-app|CLOUDFLARE/i);
});
