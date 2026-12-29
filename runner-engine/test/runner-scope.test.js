import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {
  RUNNER_REPOSITORY,
  assertRunnerRepository,
  assertRunnerOnlyProfiles,
  assertRunnerOnlyRepositories
} from "../runner-scope.js";
import {createHostDispatchLoop} from "../host-dispatcher.js";
import {createGitHubWorkflowDispatcher} from "../dispatcher.js";

test("Runner scope accepts only its immutable repository identity",()=>{
  assert.equal(assertRunnerRepository("znth8/Runner"),RUNNER_REPOSITORY);
  assert.equal(assertRunnerRepository("ZNTH8/runner"),RUNNER_REPOSITORY);
  assert.throws(()=>assertRunnerRepository("znth8/labrun"),/RUNNER_REPOSITORY_SCOPE_VIOLATION/);
  assert.throws(()=>assertRunnerOnlyProfiles([{repository:"znth8/labrun"}]),/RUNNER_REPOSITORY_SCOPE_VIOLATION/);
  assert.throws(()=>assertRunnerOnlyProfiles([{repository:RUNNER_REPOSITORY},{repository:RUNNER_REPOSITORY}]),/RUNNER_SINGLE_REPOSITORY_PROFILE_REQUIRED/);
  assert.throws(()=>assertRunnerOnlyRepositories(["znth8/Runner","znth8/labrun"]),/RUNNER_SINGLE_REPOSITORY_SCOPE_REQUIRED/);
});

test("host dispatch refuses any profile outside Runner",()=>{
  const deps={manager:{},jobs:{},audit:{write:async()=>{}}};
  assert.throws(()=>createHostDispatchLoop({repositories:[{repository:"znth8/labrun",labels:["labrun"]}],...deps}),/RUNNER_REPOSITORY_SCOPE_VIOLATION/);
});

test("GitHub workflow dispatcher cannot be configured for another repository",()=>{
  assert.throws(()=>createGitHubWorkflowDispatcher({
    installationTokenProvider:async()=>"x".repeat(32),
    allowedRepositories:["znth8/labrun"]
  }),/RUNNER_REPOSITORY_SCOPE_VIOLATION/);
  assert.throws(()=>createGitHubWorkflowDispatcher({
    installationTokenProvider:async()=>"x".repeat(32),
    allowedRepositories:["znth8/Runner","znth8/labrun"]
  }),/RUNNER_SINGLE_REPOSITORY_SCOPE_REQUIRED/);
});

test("deployable target and installation examples contain Runner only",async()=>{
  const targets=JSON.parse(await readFile(new URL("../runner-targets.example.json",import.meta.url),"utf8"));
  const installations=JSON.parse(await readFile(new URL("../deploy/installations.example.json",import.meta.url),"utf8"));
  assert.deepEqual(targets.repositories.map(item=>item.repository),[RUNNER_REPOSITORY]);
  assert.deepEqual(targets.repositories[0].allowedWorkflows,["runner-host-build.yml"]);
  assert.deepEqual(targets.repositories[0].allowedRefs,["main"]);
  assert.deepEqual(Object.keys(installations),[RUNNER_REPOSITORY]);
});

test("GitHub-hosted workflow checks out only Runner on the approved main branch",async()=>{
  const workflow=await readFile(new URL("../../.github/workflows/runner-host-build.yml",import.meta.url),"utf8");
  assert.match(workflow,/workflow_dispatch:/);
  assert.match(workflow,/runs-on: ubuntu-latest/);
  assert.match(workflow,/refs\/heads\/main/);
  assert.match(workflow,/actions\/checkout/);
  assert.match(workflow,/npm run build/);
  assert.match(workflow,/npm run build:gate/);
  assert.match(workflow,/npm test/);
  assert.match(workflow,/retention-days: 7/);
  assert.doesNotMatch(workflow,/self-hosted|repository_dispatch:|workflow_call:/);
});
