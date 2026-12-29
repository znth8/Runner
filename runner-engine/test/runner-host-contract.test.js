import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const workflow=await readFile(new URL("../consumer-workflow.example.yml",import.meta.url),"utf8");

test("cross-repository build example is inert and explicitly deprecated",()=>{
 assert.match(workflow,/^# DEPRECATED/m);
 assert.match(workflow,/must not call Runner to build, test, debug, or continue/m);
 assert.match(workflow,/already completed, approved artifacts/m);
 assert.doesNotMatch(workflow,/^on:|workflow_dispatch:|repository_dispatch:|uses:\s*znth8\/Runner/i);
 assert.doesNotMatch(workflow,/id-token:\s*write|build-command:|test-command:/);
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

const selfHostedWorkflow=await readFile(new URL("../../.github/workflows/runner-host-build.yml",import.meta.url),"utf8");

test("self-hosted build workflow is Runner-only, main-only and manually dispatched",()=>{
 assert.match(selfHostedWorkflow,/workflow_dispatch:/);
 assert.match(selfHostedWorkflow,/runs-on: \\[self-hosted, linux, x64,/);
 assert.match(selfHostedWorkflow,/GITHUB_REF.*refs\\/heads\\/main/);
 assert.match(selfHostedWorkflow,/node-version: "22"/);
 assert.match(selfHostedWorkflow,/npm run build/);
 assert.match(selfHostedWorkflow,/npm test/);
 assert.match(selfHostedWorkflow,/retention-days: 7/);
 assert.doesNotMatch(selfHostedWorkflow,/repository_dispatch:|workflow_call:/);
});
