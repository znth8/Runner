import test from "node:test";
import assert from "node:assert/strict";
import {JobQueue} from "../queue.js";
import {createJobLifecycle} from "../jobs.js";

function setup({existingRun=null}={}) {
 const events=[];
 let dispatchCalls=0;const cancelledRunIds=[],dispatches=[];
 const queue=new JobQueue();
 const dispatcher={
  dispatch:async args=>{dispatchCalls++;dispatches.push(args);return {accepted:true,acceptedAt:"2026-12-29T00:00:00.000Z"};},
  findRun:async()=>existingRun,
  listRuns:async()=>[],
  cancelRun:async({runId})=>{cancelledRunIds.push(String(runId));return {ok:true};}
 };
 const audit={write:async event=>events.push(event)};
 return {queue,jobs:createJobLifecycle({queue,dispatcher,audit}),events,cancelledRunIds,dispatches,get dispatchCalls(){return dispatchCalls;}};
}
const input={repository:"owner/private-app",workflow:"build.yml",ref:"main",labels:["kit-private"]};

test("dispatch recovers an already accepted workflow run instead of duplicating it",async()=>{
 const ctx=setup({existingRun:{id:12345,htmlUrl:"https://github.com/owner/private-app/actions/runs/12345"}});
 const queued=await ctx.jobs.enqueue(input);
 const result=await ctx.jobs.dispatchNext({repository:input.repository,runnerLabel:"kit-private",executionLabel:"kit-host-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"});
 assert.equal(ctx.dispatchCalls,0);
 assert.equal(result.job.id,queued.id);
 assert.equal(result.job.state,"dispatching");
 assert.equal(result.job.externalRunId,"12345");
 assert.equal(result.job.externalRunUrl,"https://github.com/owner/private-app/actions/runs/12345");
 assert.ok(ctx.events.some(event=>event.type==="job.dispatch_recovered"));
});

test("dispatch sends a new workflow only when no matching run exists",async()=>{
 const ctx=setup();
 await ctx.jobs.enqueue(input);
 const result=await ctx.jobs.dispatchNext({repository:input.repository,runnerLabel:"kit-private",executionLabel:"kit-host-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"});
 assert.equal(ctx.dispatchCalls,1);
 assert.equal(result.accepted.accepted,true);
 assert.equal(result.job.state,"dispatching");
});

test("queued jobs time out when no Runner-host worker is available; no hosted fallback is dispatched",async()=>{
 const ctx=setup();
 const queued=await ctx.jobs.enqueue({...input,timeoutMs:1000});
 const expired=await ctx.jobs.expireStale(Date.parse(queued.createdAt)+1001);
 assert.equal(ctx.dispatchCalls,0);
 assert.equal(expired.length,1);
 assert.equal(expired[0].state,"timed_out");
 assert.equal(expired[0].lastErrorCode,"RUNNER_CAPACITY_TIMEOUT");
 assert.ok(ctx.events.some(event=>event.type==="job.timed_out"&&event.phase==="waiting_for_runner"));
});

test("a dispatched workflow waiting for the self-hosted Runner is cancelled at the end-to-end deadline",async()=>{
 const ctx=setup();
 const queued=await ctx.jobs.enqueue({...input,timeoutMs:1000});
 await ctx.jobs.dispatchNext({repository:input.repository,runnerLabel:"kit-private",executionLabel:"kit-host-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"});
 await ctx.queue.transition(queued.id,"dispatching",{externalRunId:"12345",externalRunUrl:"https://github.com/owner/private-app/actions/runs/12345"});
 const expired=await ctx.jobs.expireStale(Date.parse(queued.createdAt)+1001);
 assert.equal(expired.length,1);
 assert.equal(expired[0].state,"timed_out");
 assert.equal(expired[0].lastErrorCode,"RUNNER_START_TIMEOUT");
 assert.deepEqual(ctx.cancelledRunIds,["12345"]);
});

test("dispatch uses the unique per-worker label, not the repository's shared profile label",async()=>{
 const ctx=setup();
 await ctx.jobs.enqueue(input);
 await ctx.jobs.dispatchNext({repository:input.repository,runnerLabel:"kit-private",executionLabel:"kit-host-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"});
 assert.equal(ctx.dispatches[0].runnerLabel,"kit-host-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
 assert.equal(ctx.dispatches[0].baseRunnerLabel,"kit-private");
});

test("dispatch refuses to fall back to a shared self-hosted label",async()=>{
 const ctx=setup();
 await ctx.jobs.enqueue(input);
 await assert.rejects(()=>ctx.jobs.dispatchNext({repository:input.repository,runnerLabel:"kit-private"}),/RUNNER_HOST_EXECUTION_LABEL_REQUIRED/);
 assert.equal(ctx.dispatchCalls,0);
 assert.equal((await ctx.jobs.list({state:"queued"})).length,1);
});
