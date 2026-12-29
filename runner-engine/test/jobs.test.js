import test from "node:test";
import assert from "node:assert/strict";
import {JobQueue} from "../queue.js";
import {createJobLifecycle} from "../jobs.js";

function setup({existingRun=null}={}) {
 const events=[];
 let dispatchCalls=0;
 const queue=new JobQueue();
 const dispatcher={
  dispatch:async()=>{dispatchCalls++;return {accepted:true,acceptedAt:"2026-12-29T00:00:00.000Z"};},
  findRun:async()=>existingRun,
  listRuns:async()=>[]
 };
 const audit={write:async event=>events.push(event)};
 return {queue,jobs:createJobLifecycle({queue,dispatcher,audit}),events,get dispatchCalls(){return dispatchCalls;}};
}
const input={repository:"owner/private-app",workflow:"build.yml",ref:"main",labels:["kit-private"]};

test("dispatch recovers an already accepted workflow run instead of duplicating it",async()=>{
 const ctx=setup({existingRun:{id:12345,htmlUrl:"https://github.com/owner/private-app/actions/runs/12345"}});
 const queued=await ctx.jobs.enqueue(input);
 const result=await ctx.jobs.dispatchNext({repository:input.repository,runnerLabel:"kit-private"});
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
 const result=await ctx.jobs.dispatchNext({repository:input.repository,runnerLabel:"kit-private"});
 assert.equal(ctx.dispatchCalls,1);
 assert.equal(result.accepted.accepted,true);
 assert.equal(result.job.state,"dispatching");
});
