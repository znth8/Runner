import test from "node:test";
import assert from "node:assert/strict";
import {CostGuard} from "../cost-guard.js";
import {QuotaManager} from "../quota-manager.js";
import {ResourceManager} from "../resource-manager.js";
import {ProviderManager} from "../provider-manager.js";
import {PriorityScheduler} from "../scheduler.js";
import {createUniversalRunnerEngine} from "../universal-engine.js";

function setup({usage=async()=>({known:true,used:0,remaining:10}),status=async()=>({state:"succeeded"}),enabled=true}={}) {
 const adapter={
  id:"mock-free",enabled,freeTierVerified:enabled,estimatedCostMinor:0,maxConcurrent:2,acceptsUntrusted:false,
  capabilities:{commands:["build"],trustLevels:["trusted"],priority:1,resourceLimits:{cpu:2,memoryMb:512}},
  submit_job:async job=>({id:"run-1",jobId:job.id}),
  get_job_status:status,cancel_job:async()=>({ok:true}),collect_artifacts:async()=>[],
  get_usage:usage,health_check:async()=>({healthy:true})
 };
 const costGuard=new CostGuard({providers:[adapter]});
 const quotaManager=new QuotaManager();
 const resourceManager=new ResourceManager({limits:{cpu:2,memoryMb:512,pidsLimit:32,concurrency:2}});
 const providerManager=new ProviderManager({providers:[adapter],costGuard});
 const scheduler=new PriorityScheduler();
 const engine=createUniversalRunnerEngine({providerManager,resourceManager,quotaManager,costGuard,scheduler});
 return {engine,adapter,costGuard,quotaManager,resourceManager,scheduler};
}
const job=(overrides={})=>({id:"integration-1",repository:"znth8/Runner",command:{name:"build"},inputs:{revision:"abc"},resources:{cpu:1,memoryMb:128,pids:4},...overrides});

test("engine submits, reconciles terminal status and releases reservations",async()=>{
 const states=[{state:"running"},{state:"succeeded"}];
 const ctx=setup({status:async()=>states.shift()});
 const accepted=await ctx.engine.submit(job());
 assert.equal(accepted.accepted,true);
 const submitted=await ctx.engine.runNext();
 assert.equal(submitted.state,"submitted");
 assert.equal(submitted.providerId,"mock-free");
 assert.equal(ctx.resourceManager.snapshot().reserved["integration-1"].cpu,1);
 assert.equal((await ctx.engine.reconcile("integration-1")).state,"running");
 assert.equal((await ctx.engine.reconcile("integration-1")).state,"succeeded");
 assert.deepEqual(ctx.resourceManager.snapshot().reserved,{});
 assert.equal(ctx.costGuard.snapshot().providers["mock-free"].jobs,0);
});

test("engine fails closed when provider quota cannot be verified",async()=>{
 const ctx=setup({usage:async()=>({known:false})});
 await ctx.engine.submit(job({id:"unknown-quota"}));
 const result=await ctx.engine.runNext();
 assert.equal(result.state,"quota_blocked");
 assert.equal(result.errorCode,"PROVIDER_QUOTA_UNKNOWN_OR_EXHAUSTED");
 assert.deepEqual(ctx.resourceManager.snapshot().reserved,{});
});

test("engine rejects untrusted and production deployment jobs before queueing",async()=>{
 const ctx=setup();
 await assert.rejects(()=>ctx.engine.submit(job({id:"untrusted",trustLevel:"untrusted"})),/UNTRUSTED_PROVIDER_DENIED/);
 await assert.rejects(()=>ctx.engine.submit(job({id:"prod",command:{name:"deploy-production"}})),/PRODUCTION_DEPLOYMENT_NOT_SUPPORTED/);
 assert.equal(ctx.scheduler.snapshot().length,0);
});

test("engine never submits through a disabled or cost-unverified provider",async()=>{
 const ctx=setup({enabled:false});
 await ctx.engine.submit(job({id:"disabled-provider"}));
 const result=await ctx.engine.runNext();
 assert.equal(result.state,"quota_blocked");
 assert.equal(result.errorCode,"NO_VERIFIED_ZERO_COST_PROVIDER");
});
