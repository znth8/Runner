import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const workflow=await readFile(new URL("../consumer-workflow.example.yml",import.meta.url),"utf8");

test("private consumer workflow is a dispatch-only wrapper for the public Runner-hosted build",()=>{
 assert.match(workflow,/^run-name:\s*\$\{\{ inputs\.kit_job_id \}\}$/m);
 assert.match(workflow,/uses:\s*znth8\/Runner\/\.github\/workflows\/runner-build\.yml@main/);
 assert.match(workflow,/kit_job_id/);
 assert.match(workflow,/kit_runner_label/);
 assert.doesNotMatch(workflow,/runs-on:/);
 assert.doesNotMatch(workflow,/ubuntu-latest/);
 assert.doesNotMatch(workflow,/pull_request:/);
 assert.doesNotMatch(workflow,/actions\/checkout/);
 assert.doesNotMatch(workflow,/artifact_path: dist/);
});

const dockerProvider=await readFile(new URL("../docker.js",import.meta.url),"utf8");

const runnerDockerfile=await readFile(new URL("../Dockerfile",import.meta.url),"utf8");

test("read-only Runner workers provide an ephemeral writable home for tool caches",()=>{
 assert.match(dockerProvider,/--tmpfs","\/home\/runner:rw,nosuid,size=512m,uid=1001,gid=1001,mode=0700/);
 assert.match(dockerProvider,/--env","HOME=\/home\/runner/);
 assert.match(runnerDockerfile,/^ENV HOME=\/home\/runner$/m);
});

const daemon=await readFile(new URL("../daemon.mjs",import.meta.url),"utf8");

test("host daemon does not run a competing job reconciliation monitor",()=>{
 assert.doesNotMatch(daemon,/jobs\\.startMonitor/);
 assert.doesNotMatch(daemon,/jobs\\.stopMonitor/);
});
