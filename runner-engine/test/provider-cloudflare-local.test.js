import test from "node:test";
import assert from "node:assert/strict";
import {createCloudflareWorkersBuildsProvider} from "../provider-cloudflare.js";
import {createLocalRunnerProvider} from "../provider-local.js";

const job={id:"cloudflare-mock-1",command:{name:"build"},inputs:{buildRef:{branch:"main",commit:"abc123"}}};

test("Cloudflare Workers Builds adapter is disabled by default and never contacts API",async()=>{
 let calls=0;
 const provider=createCloudflareWorkersBuildsProvider({accountId:"account-test",workerTag:"test",triggerUuid:"trigger-test",credentialProvider:async()=>"fake-token",fetchImpl:async()=>{calls++;throw new Error("must not call")}});
 await assert.rejects(()=>provider.submit_job(job),/PROVIDER_DISABLED_COST_OR_PRODUCTION_GATE/);
 assert.equal(calls,0);
});

test("Cloudflare adapter requires separate production approval in addition to zero-cost verification",async()=>{
 let calls=0;
 const provider=createCloudflareWorkersBuildsProvider({accountId:"account-test",triggerUuid:"trigger-test",credentialProvider:async()=>"fake-token",fetchImpl:async()=>{calls++;return {ok:true,json:async()=>({success:true,result:{build_uuid:"b1"}})};},enabled:true,freeTierVerified:true,estimatedCostMinor:0,allowProductionDeployment:false,commands:["build"]});
 await assert.rejects(()=>provider.submit_job(job),/PROVIDER_DISABLED_COST_OR_PRODUCTION_GATE/);
 assert.equal(calls,0);
});

test("Cloudflare adapter sends only mock build request after all explicit gates",async()=>{
 const requests=[];
 const provider=createCloudflareWorkersBuildsProvider({accountId:"account-test",triggerUuid:"trigger-test",credentialProvider:async()=>"opaque-token",fetchImpl:async(url,init)=>(requests.push({url,init}),{ok:true,json:async()=>({success:true,result:{build_uuid:"build-42",status:"submitted"}})}),enabled:true,freeTierVerified:true,estimatedCostMinor:0,allowProductionDeployment:true,commands:["build"]});
 const accepted=await provider.submit_job(job);
 assert.equal(accepted.runId,"build-42");
 assert.equal(requests.length,1);
 assert.match(requests[0].url,/accounts\/account-test\/builds\/triggers\/trigger-test\/builds$/);
 assert.equal(requests[0].init.method,"POST");
 assert.equal(requests[0].init.headers.authorization,"Bearer opaque-token");
});

test("Cloudflare adapter refuses missing build trigger or build reference",async()=>{
 const provider=createCloudflareWorkersBuildsProvider({accountId:"account-test",triggerUuid:"trigger-test",credentialProvider:async()=>"token",fetchImpl:async()=>({ok:true,json:async()=>({success:true,result:{}})}),enabled:true,freeTierVerified:true,estimatedCostMinor:0,allowProductionDeployment:true});
 await assert.rejects(()=>provider.submit_job({...job,inputs:{}}),/CLOUDFLARE_TRIGGER_AND_BUILD_REF_REQUIRED/);
});

test("Local Runner adapter is disabled unless explicitly verified zero-cost",async()=>{
 let calls=0;
 const provider=createLocalRunnerProvider({transport:async()=>{calls++;return {ok:true}}});
 await assert.rejects(()=>provider.submit_job(job),/PROVIDER_DISABLED_COST_UNVERIFIED/);
 assert.equal(calls,0);
});

test("Local Runner adapter passes normalized operations to local transport only when enabled",async()=>{
 const calls=[];
 const provider=createLocalRunnerProvider({enabled:true,freeTierVerified:true,estimatedCostMinor:0,capabilities:{commands:["build"]},transport:async request=>(calls.push(request),{ok:true})});
 assert.deepEqual(await provider.submit_job(job),{ok:true});
 assert.equal(calls.length,1);
 assert.equal(calls[0].operation,"submit_job");
 assert.equal(calls[0].payload.id,job.id);
});
