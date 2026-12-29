import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const workflow=await readFile(new URL("../../.github/workflows/runner-build.yml",import.meta.url),"utf8");

test("public reusable Runner build can execute only on a Runner-managed self-hosted worker",()=>{
 assert.match(workflow,/^\s*runs-on:\s*\[self-hosted,\s*linux,/m);
 assert.match(workflow,/RUNNER_ENVIRONMENT/);
 assert.match(workflow,/RUNNER_NAME/);
 assert.match(workflow,/RUNNER_REQUESTED_LABEL/);
 assert.match(workflow,/kit-host-\[a-f0-9\]\{32\}/);
 assert.doesNotMatch(workflow,/ubuntu-latest/);
 assert.doesNotMatch(workflow,/actions\/checkout@v4/);
});
