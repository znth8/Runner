import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const workflow=await readFile(new URL("../consumer-workflow.example.yml",import.meta.url),"utf8");

test("private consumer requests a GitHub-hosted reusable build",()=>{
 assert.match(workflow,/^run-name:\s*Runner build$/m);
 assert.match(workflow,/uses:\s*znth8\/Runner\/\.github\/workflows\/runner-build\.yml@92e5254a8acef13638f8efc76b4514c920450caa/);
 assert.match(workflow,/id-token:\s*write/);
 assert.match(workflow,/artifact_path/);
 assert.doesNotMatch(workflow,/runs-on:|ubuntu-latest|pull_request:|actions\/checkout|kit_job_id|kit_runner_label/);
});

const dockerProvider=await readFile(new URL("../docker.js",import.meta.url),"utf8");
const runnerDockerfile=await readFile(new URL("../Dockerfile",import.meta.url),"utf8");

test("optional self-hosted Docker workers have a disposable writable home for tool caches",()=>{
 assert.match(dockerProvider,/--tmpfs","\/home\/runner:rw,nosuid,size=512m,uid=1001,gid=1001,mode=0700/);
 assert.match(dockerProvider,/--env","HOME=\/home\/runner/);
 assert.match(runnerDockerfile,/^ENV HOME=\/home\/runner$/m);
});

const daemon=await readFile(new URL("../daemon.mjs",import.meta.url),"utf8");

test("optional host daemon does not run a competing job reconciliation monitor",()=>{
 assert.doesNotMatch(daemon,/jobs\.startMonitor/);
 assert.doesNotMatch(daemon,/jobs\.stopMonitor/);
});
