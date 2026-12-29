import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {normalizeJob,transitionJob,classifyProviderError,assertProviderContract} from "../protocol.js";
import {CostGuard} from "../cost-guard.js";
import {ResourceManager} from "../resource-manager.js";
import {PriorityScheduler} from "../scheduler.js";
import {PersistentPriorityScheduler} from "../persistent-scheduler.js";
import {evaluateJobTrust,assertNoSecretMaterial} from "../security-gateway.js";

const job=(overrides={})=>({id:"job-1",repository:"owner/repo",command:{name:"build"},inputs:{revision:"abc"},resources:{cpu:1,memoryMb:128},...overrides});
const provider=(overrides={})=>({id:"free-ci",enabled:true,freeTierVerified:true,estimatedCostMinor:0,maxConcurrent:2,acceptsUntrusted:false,capabilities:{commands:["build"],trustLevels:["trusted"]},submit_job:async()=>({}),get_job_status:async()=>({}),cancel_job:async()=>({}),collect_artifacts:async()=>({}),get_usage:async()=>({}),health_check:async()=>({healthy:true}),...overrides});

test("KURP normalizes valid jobs and derives stable idempotency keys",()=>{
 const a=normalizeJob(job()),b=normalizeJob(job());
 assert.equal(a.protocol,"1.0.0");assert.equal(a.idempotencyKey,b.idempotencyKey);
 assert.equal(a.costPolicy,"zero");assert.ok(Object.isFrozen(a));
});
test("KURP rejects invalid repository, command and nonzero cost policy",()=>{
 assert.throws(()=>normalizeJob(job({repository:"not-a-repo"})),/KURP_REPOSITORY_INVALID/);
 assert.throws(()=>normalizeJob(job({command:{name:"bad command"}})),/KURP_COMMAND_INVALID/);
 assert.throws(()=>normalizeJob(job({costPolicy:"paid"})),/KURP_COST_POLICY_UNSUPPORTED/);
});
test("KURP enforces valid state transitions",()=>{
 const queued={state:"queued"};assert.equal(transitionJob(queued,"scheduled").state,"scheduled");
 assert.throws(()=>transitionJob(queued,"running"),/KURP_INVALID_STATE_TRANSITION/);
});
test("provider errors are classified without leaking arbitrary details",()=>{
 assert.equal(classifyProviderError({code:"RATE_LIMIT"}),"QUOTA_BLOCKED");
 assert.equal(classifyProviderError({code:"ETIMEDOUT"}),"TIMEOUT");
 assert.equal(classifyProviderError({code:"ECONNRESET"}),"TRANSIENT");
});
test("provider contract rejects missing required methods",()=>{
 assert.equal(assertProviderContract(provider()).id,"free-ci");
 assert.throws(()=>assertProviderContract({id:"broken",capabilities:{}}),/KURP_METHOD_MISSING_SUBMIT_JOB/);
});
test("CostGuard allows only verified zero-cost enabled providers",()=>{
 const guard=new CostGuard({providers:[provider()]});
 assert.equal(guard.evaluate("free-ci",{}).allowed,true);
 assert.equal(guard.evaluate("unknown",{}).reason,"PROVIDER_COST_NOT_VERIFIED_ZERO");
});
test("CostGuard enforces quota, concurrency and reservations",()=>{
 const guard=new CostGuard({providers:[provider()]});
 guard.reserve("free-ci");guard.reserve("free-ci");
 assert.equal(guard.evaluate("free-ci",{}).reason,"PROVIDER_CONCURRENCY_LIMIT");
 guard.release("free-ci");assert.equal(guard.evaluate("free-ci",{}).allowed,true);
 guard.report("free-ci",{quotaRemaining:0});
 assert.equal(guard.evaluate("free-ci",{}).reason,"PROVIDER_QUOTA_EXHAUSTED");
});
test("CostGuard rejects paid budget configuration",()=>{
 assert.throws(()=>new CostGuard({budgetMinor:1}),/KIT_BUDGET_MUST_BE_ZERO/);
});
test("ResourceManager enforces individual and aggregate reservations",()=>{
 const rm=new ResourceManager({limits:{cpu:2,memoryMb:512,pidsLimit:32,concurrency:2}});
 assert.equal(rm.canReserve("a",{cpu:1,memoryMb:256,pids:8}),true);
 rm.reserve("a",{cpu:1,memoryMb:256,pids:8});
 assert.equal(rm.canReserve("b",{cpu:1.5,memoryMb:300,pids:8}),false);
 assert.throws(()=>rm.reserve("b",{cpu:1.5,memoryMb:300}),/RESOURCE_QUOTA_BLOCKED/);
 assert.equal(rm.release("a"),true);assert.equal(rm.release("a"),false);
});
test("ResourceManager rejects unknown and over-limit dimensions",()=>{
 const rm=new ResourceManager({limits:{cpu:1,memoryMb:256}});
 assert.equal(rm.canFit({cpu:2}),false);assert.equal(rm.canFit({gpu:1}),false);
});
test("PriorityScheduler deduplicates identical jobs and orders by priority",()=>{
 const q=new PriorityScheduler();
 const low=q.enqueue(job({id:"low",idempotencyKey:"same-key-00000001"}),{priority:1});
 const dup=q.enqueue(job({id:"dup",idempotencyKey:"same-key-00000001"}));
 assert.equal(low.deduplicated,false);assert.equal(dup.deduplicated,true);
 q.enqueue(job({id:"high",idempotencyKey:"different-key-0001"}),{priority:10});
 assert.equal(q.claim().job.id,"high");
});
test("PriorityScheduler respects not-before, capacity and terminal completion",()=>{
 const q=new PriorityScheduler({maxQueued:1});
 q.enqueue(job(),{notBefore:Date.now()+60000});
 assert.equal(q.claim(),null);
 assert.throws(()=>q.enqueue(job({id:"job-2",idempotencyKey:"different-key-0002"})),/QUEUE_FULL/);
 const key=q.snapshot()[0].job.idempotencyKey;
 assert.equal(q.complete(key,{state:"succeeded"}),true);
 assert.equal(q.snapshot()[0].state,"succeeded");
});
test("security gateway blocks production deploy and unsafe untrusted jobs",()=>{
 assert.equal(evaluateJobTrust({trustLevel:"trusted",command:{name:"build"}}).allowed,true);
 assert.equal(evaluateJobTrust({trustLevel:"trusted",command:{name:"deploy-prod"}}).reason,"PRODUCTION_DEPLOYMENT_NOT_SUPPORTED");
 assert.equal(evaluateJobTrust({trustLevel:"untrusted",command:{name:"build"}},{providerCapabilities:{trustLevels:["untrusted"]},repositoryPolicy:{allowUntrusted:true,secretsAvailable:true}}).reason,"UNTRUSTED_JOB_MUST_NOT_RECEIVE_SECRETS");
});
test("job data secret scanner rejects credentials",()=>{
 assert.equal(assertNoSecretMaterial({inputs:{revision:"abc"}}),true);
 assert.throws(()=>assertNoSecretMaterial({inputs:{apiToken:"do-not-store"}}),/SECRET_MATERIAL_FORBIDDEN_IN_JOB_DATA/);
});
test("persistent scheduler persists, deduplicates and reloads jobs with restrictive permissions",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"kit-runner-test-"));const file=join(dir,"queue.json");
 try{
  const q=await PersistentPriorityScheduler.open({filePath:file});
  const first=await q.enqueue(job());const duplicate=await q.enqueue(job({id:"duplicate"}));
  assert.equal(first.deduplicated,false);assert.equal(duplicate.deduplicated,true);
  const claimed=await q.claim();assert.equal(claimed.job.id,"job-1");
  const q2=await PersistentPriorityScheduler.open({filePath:file});
  const items=await q2.snapshot();assert.equal(items.length,1);assert.equal(items[0].state,"claimed");
  assert.equal((await stat(file)).mode&0o077,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("persistent scheduler rejects secret-bearing provider references",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"kit-runner-test-"));const file=join(dir,"queue.json");
 try{
  const q=await PersistentPriorityScheduler.open({filePath:file});const item=await q.enqueue(job());
  await assert.rejects(()=>q.markSubmitted(item.job.idempotencyKey,{providerId:"free-ci",providerRef:{accessToken:"secret"}}),/SECRET_MATERIAL_FORBIDDEN_IN_JOB_DATA/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
