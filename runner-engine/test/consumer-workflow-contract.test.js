import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const reusableWorkflow=await readFile(new URL("../../.github/workflows/runner-build.yml",import.meta.url),"utf8");
const consumerWorkflow=await readFile(new URL("../consumer-workflow.example.yml",import.meta.url),"utf8");

test("private repository requests a build through a manual GitHub Actions dispatch",()=>{
 assert.match(consumerWorkflow,/^on:\n  workflow_dispatch:/m);
 assert.match(consumerWorkflow,/uses:\s*znth8\/Runner\/\.github\/workflows\/runner-build\.yml@92e5254a8acef13638f8efc76b4514c920450caa/);
 assert.match(consumerWorkflow,/id-token:\s*write/);
 assert.match(consumerWorkflow,/artifact_path:\s*\$\{\{\s*inputs\.artifact_path\s*\}\}/);
 assert.match(consumerWorkflow,/build-command:/);
 assert.match(consumerWorkflow,/test-command:/);
 assert.doesNotMatch(consumerWorkflow,/runs-on:|actions\/checkout|kit_job_id|kit_runner_label/);
});

test("the shared build workflow uses GitHub-hosted compute and checks caller identity",()=>{
 assert.match(reusableWorkflow,/runs-on:\s*ubuntu-latest/);
 assert.match(reusableWorkflow,/runner-access-gate/);
 assert.doesNotMatch(reusableWorkflow,/self-hosted|kit-host-/);
});

test("the private caller chooses its language toolchain and commands",()=>{
 assert.match(reusableWorkflow,/setup-command/);
 assert.match(reusableWorkflow,/install-command/);
 assert.match(reusableWorkflow,/build-command/);
 assert.match(reusableWorkflow,/test-command/);
 assert.doesNotMatch(reusableWorkflow,/test -f "\$WORKING_DIRECTORY\/package\.json"/);
});
