import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const workflow=await readFile(new URL("../../.github/workflows/runner-build.yml",import.meta.url),"utf8");

test("private builds execute on a standard GitHub-hosted runner",()=>{
 assert.match(workflow,/^\s*runs-on:\s*ubuntu-latest$/m);
 assert.match(workflow,/uses:\s*\$\/.github\/actions\/runner-access-gate/);
 assert.match(workflow,/id-token:\s*write/);
 assert.doesNotMatch(workflow,/self-hosted|kit-host-/);
});

test("caller repository checkout does not persist its token",()=>{
 assert.match(workflow,/actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1/);
 assert.match(workflow,/persist-credentials:\s*false/);
});

test("Node setup uses the supported node-version input",()=>{
 assert.match(workflow,/actions\/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce/);
 assert.match(workflow,/node-version:\s*\$\{\{\s*inputs\.node-version\s*\}\}/);
 assert.doesNotMatch(workflow,/node_version:/);
});

test("optional result artifact remains in the private caller workflow run",()=>{
 assert.match(workflow,/artifact_path/);
 assert.match(workflow,/actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02/);
 assert.match(workflow,/retention-days:\s*7/);
});
