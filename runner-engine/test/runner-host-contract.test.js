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

test("legacy Docker worker source is retained but not part of the hosted execution path",()=>{
 assert.match(dockerProvider,/--tmpfs","\/home\/runner:rw,nosuid,size=512m,uid=1001,gid=1001,mode=0700/);
 assert.match(dockerProvider,/--env","HOME=\/home\/runner/);
 assert.match(runnerDockerfile,/^ENV HOME=\/home\/runner$/m);
});

const daemon=await readFile(new URL("../daemon.mjs",import.meta.url),"utf8");

test("legacy host daemon does not run a competing job reconciliation monitor",()=>{
 assert.doesNotMatch(daemon,/jobs\.startMonitor/);
 assert.doesNotMatch(daemon,/jobs\.stopMonitor/);
});

const hostedWorkflow=await readFile(new URL("../../.github/workflows/runner-host-build.yml",import.meta.url),"utf8");

test("manual build workflow uses GitHub-hosted compute with bounded permissions and retention",()=>{
 assert.match(hostedWorkflow,/workflow_dispatch:/);
 assert.match(hostedWorkflow,/runs-on: ubuntu-latest/);
 assert.ok(hostedWorkflow.includes("refs/heads/main"));
 assert.match(hostedWorkflow,/node-version: "22"/);
 assert.match(hostedWorkflow,/npm run build/);
 assert.match(hostedWorkflow,/npm run build:gate/);
 assert.match(hostedWorkflow,/npm test/);
 assert.match(hostedWorkflow,/retention-days: 7/);
 assert.match(hostedWorkflow,/persist-credentials: false/);
 assert.doesNotMatch(hostedWorkflow,/self-hosted|id-token:\s*write|repository_dispatch:|workflow_call:/);
});
