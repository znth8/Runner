import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const workflow=await readFile(new URL("../consumer-workflow.example.yml",import.meta.url),"utf8");

test("consumer workflow is pinned to the Runner-managed self-hosted worker contract",()=>{
 assert.match(workflow,/runs-on:\s*\[self-hosted,\s*linux,/);
 assert.match(workflow,/RUNNER_ENVIRONMENT/);
 assert.match(workflow,/RUNNER_NAME/);
 assert.match(workflow,/^run-name:\s*\$\{\{ inputs\.kit_job_id \}\}$/m);
 assert.match(workflow,/kit_runner_label/);
 assert.match(workflow,/kit-host-\[a-f0-9\]\{32\}/);
 assert.doesNotMatch(workflow,/ubuntu-latest/);
 assert.doesNotMatch(workflow,/pull_request:/);
});
