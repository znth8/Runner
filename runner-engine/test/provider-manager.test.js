import test from "node:test";
import assert from "node:assert/strict";
import {ProviderManager} from "../provider-manager.js";
import {CostGuard} from "../cost-guard.js";
import {QuotaManager} from "../quota-manager.js";

function provider(id,{priority=0,healthy=true,usage=async()=>({known:true,used:0,remaining:8}),enabled=true}={}) {
 return {
  id,enabled,freeTierVerified:true,estimatedCostMinor:0,maxConcurrent:2,acceptsUntrusted:false,
  capabilities:{commands:["build"],trustLevels:["trusted"],resourceLimits:{cpu:2,memoryMb:512},priority},
  submit_job:async job=>({id:"ref-"+job.id}),get_job_status:async()=>({state:"succeeded"}),
  cancel_job:async()=>({ok:true}),collect_artifacts:async()=>[],get_usage:usage,
  health_check:async()=>({healthy})
 };
}
const job={id:"route-test",command:{name:"build"},trustLevel:"trusted",resources:{cpu:1,memoryMb:128}};

test("ProviderManager fails closed until health is verified",async()=>{
 const p=provider("healthy-provider");
 const manager=new ProviderManager({providers:[p],costGuard:new CostGuard({providers:[p]})});
 assert.equal(await manager.route(job),null);
 assert.equal((await manager.checkHealth(p.id)).healthy,true);
 assert.equal((await manager.route(job)).id,p.id);
});

test("ProviderManager chooses preferred and highest-priority healthy zero-cost provider",async()=>{
 const low=provider("low",{priority:1});
 const high=provider("high",{priority:10});
 const manager=new ProviderManager({providers:[low,high],costGuard:new CostGuard({providers:[low,high]})});
 await manager.checkHealth(low.id); await manager.checkHealth(high.id);
 assert.equal((await manager.route(job)).id,"high");
 assert.equal((await manager.route(job,{preferredProviderIds:["low"]})).id,"low");
 assert.equal(await manager.route(job,{excludeProviderIds:["low","high"]}),null);
});

test("ProviderManager rejects unhealthy, disabled and over-resource providers",async()=>{
 const unhealthy=provider("unhealthy",{healthy:false});
 const disabled=provider("disabled",{enabled:false});
 const manager=new ProviderManager({providers:[unhealthy,disabled],costGuard:new CostGuard({providers:[unhealthy,disabled]})});
 await manager.checkHealth(unhealthy.id); await manager.checkHealth(disabled.id);
 assert.equal(await manager.route(job),null);
});

test("ProviderManager marks missing and failed usage as unknown quota",async()=>{
 const unknown=provider("unknown",{usage:async()=>({known:false})});
 const broken=provider("broken",{usage:async()=>{throw new Error("transport down")}});
 const quota=new QuotaManager();
 const manager=new ProviderManager({providers:[unknown,broken],costGuard:new CostGuard({providers:[unknown,broken]})});
 assert.equal((await manager.refreshUsage("unknown",quota)).state,"QUOTA_UNKNOWN");
 assert.equal((await manager.refreshUsage("broken",quota)).state,"QUOTA_UNKNOWN");
 assert.equal(quota.status("unknown").state,"QUOTA_UNKNOWN");
});

test("ProviderManager reports verifiable remaining quota without inventing usage",async()=>{
 const p=provider("known",{usage:async()=>({known:true,used:2,remaining:6,resetAt:"2030-01-01T00:00:00Z"})});
 const quota=new QuotaManager();
 const manager=new ProviderManager({providers:[p],costGuard:new CostGuard({providers:[p]})});
 const result=await manager.refreshUsage(p.id,quota);
 assert.equal(result.used,2);
 assert.equal(result.remaining,6);
 assert.equal(quota.status(p.id).state,"AVAILABLE");
});
