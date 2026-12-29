import {normalizeJob,classifyProviderError} from "./protocol.js";
import {PriorityScheduler} from "./scheduler.js";
import {JobDeduplicator} from "./job-deduplication.js";
import {RecoveryEngine} from "./recovery.js";
import {evaluateJobTrust,assertNoSecretMaterial} from "./security-gateway.js";
import {assertRunnerRepository} from "./runner-scope.js";

export function createUniversalRunnerEngine({providerManager,resourceManager,quotaManager,costGuard,scheduler=new PriorityScheduler(),deduplicator=new JobDeduplicator(),recovery=new RecoveryEngine(),artifactRegistry,audit={write:async()=>{}},repositoryPolicies={}}={}) {
 if(!providerManager||!resourceManager||!quotaManager||!costGuard)throw new Error("UNIVERSAL_ENGINE_DEPENDENCIES_REQUIRED");
 const jobs=new Map(),reservedJobs=new Set();
 async function record(type,data={}){await audit.write({type,at:new Date().toISOString(),...data});}
 async function restore(jobId){if(jobs.has(jobId))return jobs.get(jobId);const items=await scheduler.snapshot();const item=items.find(x=>x.job.id===jobId);if(!item)return null;const job=Object.freeze({...item.job,state:item.state==="claimed"?"queued":item.state,priority:item.priority,notBefore:item.notBefore,providerId:item.providerId||null,providerRef:item.providerRef||null,updatedAt:item.updatedAt||new Date().toISOString()});if(["submitted","running"].includes(job.state)&&job.providerId&&!reservedJobs.has(job.id)){costGuard.reserve(job.providerId,job);try{resourceManager.reserve(job.id,job.resources);reservedJobs.add(job.id);}catch(error){costGuard.release(job.providerId);throw error;}}jobs.set(jobId,job);return job;}
 return Object.freeze({
  async submit(input,{priority=0,notBefore=Date.now()}={}) {
   assertRunnerRepository(input?.repository);
   const job=normalizeJob(input);assertNoSecretMaterial(job);
   const trust=evaluateJobTrust(job,{repositoryPolicy:repositoryPolicies[job.repository]||{}});
   if(!trust.allowed)throw new Error(trust.reason);
   const dedupe=deduplicator.claim(job);
   if(dedupe.duplicate)return Object.freeze({accepted:true,deduplicated:true,existing:dedupe.record});
   try{const queued=await scheduler.enqueue(job,{priority,notBefore});if(queued.deduplicated){deduplicator.release(dedupe.key);return Object.freeze({accepted:true,deduplicated:true,existing:queued.job});}const recordJob=Object.freeze({...job,state:"queued",priority,notBefore,providerId:null,providerRef:null});jobs.set(job.id,recordJob);await record("job.queued",{jobId:job.id,repository:job.repository,priority,idempotencyKey:job.idempotencyKey});return Object.freeze({accepted:true,deduplicated:false,job:recordJob});}
   catch(error){deduplicator.release(dedupe.key);throw error;}
  },
  async runNext({now=Date.now()}={}) {
   const claim=await scheduler.claim(now);if(!claim)return null;
   let job=jobs.get(claim.job.id)||Object.freeze({...claim.job,state:"queued",priority:claim.priority,notBefore:claim.notBefore,providerId:null,providerRef:null});jobs.set(job.id,job);
   let provider,providerReserved=false;
   try{
    if(!resourceManager.canFit(job.resources)){job=Object.freeze({...job,state:"failed",errorCode:"RESOURCE_REQUEST_EXCEEDS_LIMIT",updatedAt:new Date().toISOString()});jobs.set(job.id,job);await scheduler.complete(job.idempotencyKey,{state:"failed"});return job;}
    if(!resourceManager.canReserve(job.id,job.resources)){job=Object.freeze({...job,state:"queued",errorCode:"RESOURCE_CAPACITY_TEMPORARILY_UNAVAILABLE",updatedAt:new Date().toISOString()});jobs.set(job.id,job);await scheduler.release(job.idempotencyKey,{delayMs:5000});return job;}
    for(const candidate of providerManager.list())await providerManager.checkHealth(candidate.id);
    provider=await providerManager.route(job,{excludeProviderIds:job.failedProviderIds||[],resourceCheck:()=>resourceManager.canReserve(job.id,job.resources)});
    if(!provider){job=Object.freeze({...job,state:"quota_blocked",errorCode:"NO_VERIFIED_ZERO_COST_PROVIDER",updatedAt:new Date().toISOString()});jobs.set(job.id,job);await scheduler.complete(job.idempotencyKey,{state:"quota_blocked"});await record("job.quota_blocked",{jobId:job.id});return job;}
    await providerManager.refreshUsage(provider.id,quotaManager);
    const quota=quotaManager.status(provider.id);
    if(quota.state!=="AVAILABLE"){job=Object.freeze({...job,state:"quota_blocked",errorCode:"PROVIDER_QUOTA_UNKNOWN_OR_EXHAUSTED",updatedAt:new Date().toISOString()});jobs.set(job.id,job);await scheduler.complete(job.idempotencyKey,{state:"quota_blocked"});await record("job.quota_blocked",{jobId:job.id,providerId:provider.id});return job;}
    costGuard.reserve(provider.id,job);providerReserved=true;
    resourceManager.reserve(job.id,job.resources);reservedJobs.add(job.id);
    job=Object.freeze({...job,state:"scheduled",providerId:provider.id,updatedAt:new Date().toISOString()});jobs.set(job.id,job);
    const ref=await provider.submit_job(job);
    job=Object.freeze({...job,state:"submitted",providerId:provider.id,providerRef:ref,updatedAt:new Date().toISOString()});jobs.set(job.id,job);
    if(typeof scheduler.markSubmitted==="function")await scheduler.markSubmitted(job.idempotencyKey,{providerId:provider.id,providerRef:ref});
    await record("job.submitted",{jobId:job.id,providerId:provider.id,providerRefId:ref?.runId||ref?.id||null});
    return job;
   }catch(error){
    resourceManager.release(job.id);reservedJobs.delete(job.id);if(providerReserved&&provider?.id)costGuard.release(provider.id);
    const classification=classifyProviderError(error),failedProviderIds=provider?.id?[...new Set([...(job.failedProviderIds||[]),provider.id])]:[...(job.failedProviderIds||[])];
    if(classification==="QUOTA_BLOCKED"){job=Object.freeze({...job,state:"quota_blocked",errorCode:classification,failedProviderIds,updatedAt:new Date().toISOString()});await scheduler.complete(job.idempotencyKey,{state:"quota_blocked"});}
    else {const retry=recovery.schedule(job.id,{classification,attempt:job.attempt||0});job=Object.freeze({...job,state:retry.retry?"recovery_pending":"failed",attempt:retry.attempt||job.attempt||0,failedProviderIds,errorCode:classification,updatedAt:new Date().toISOString()});if(retry.retry)await scheduler.release(job.idempotencyKey,{delayMs:retry.delayMs});else await scheduler.complete(job.idempotencyKey,{state:"failed"});}
    jobs.set(job.id,job);await record("job.submit_failed",{jobId:job.id,classification,retry:job.state==="recovery_pending"});return job;
   }
  },
  async reconcile(jobId) {
   let job=await restore(jobId);if(!job)throw new Error("JOB_NOT_FOUND");
   if(!["submitted","running"].includes(job.state))return job;
   const adapter=providerManager.getProvider(job.providerId);if(!adapter)throw new Error("PROVIDER_NOT_FOUND");
   const status=await adapter.get_job_status(job.providerRef);
   const state=({queued:"submitted",pending:"submitted",created:"submitted",scheduled:"submitted",submitted:"submitted",in_progress:"running",running:"running",success:"succeeded",successful:"succeeded",succeeded:"succeeded",failed:"failed",failure:"failed",errored:"failed",cancelled:"cancelled",canceled:"cancelled",timed_out:"timed_out",timeout:"timed_out"})[String(status?.state||status?.status||"").toLowerCase()];
   if(!state)return job;
   job=Object.freeze({...job,state,providerStatus:status,providerRef:{...job.providerRef,...(status?.workflowId?{workflowId:status.workflowId}:{}),...(status?.id?{runId:status.id}:{})},updatedAt:new Date().toISOString()});jobs.set(jobId,job);
   if(typeof scheduler.markStatus==="function")await scheduler.markStatus(job.idempotencyKey,{state,providerId:job.providerId,providerRef:job.providerRef});
   if(["succeeded","failed","cancelled","timed_out"].includes(state)){resourceManager.release(jobId);if(reservedJobs.delete(jobId))costGuard.release(job.providerId);await scheduler.complete(job.idempotencyKey,{state});recovery.complete(jobId);await record("job.completed",{jobId,state,providerId:job.providerId});}
   return job;
  },
  async recoverPending(){const items=await scheduler.snapshot(),results=[];for(const item of items)if(["submitted","running"].includes(item.state)&&item.providerRef){const job=await restore(item.job.id);if(job)results.push(await this.reconcile(job.id));}return results;},
  async cancel(jobId){const job=await restore(jobId);if(!job)throw new Error("JOB_NOT_FOUND");if(["queued","recovery_pending"].includes(job.state)||job.state==="claimed"){await scheduler.complete(job.idempotencyKey,{state:"cancelled"});resourceManager.release(jobId);if(reservedJobs.delete(jobId))costGuard.release(job.providerId);const next=Object.freeze({...job,state:"cancelled",updatedAt:new Date().toISOString()});jobs.set(jobId,next);return next;}const provider=providerManager.getProvider(job.providerId);if(!provider)throw new Error("PROVIDER_NOT_FOUND");await provider.cancel_job(job.providerRef);const next=Object.freeze({...job,state:"cancelled",updatedAt:new Date().toISOString()});jobs.set(jobId,next);resourceManager.release(jobId);if(reservedJobs.delete(jobId))costGuard.release(job.providerId);await scheduler.complete(job.idempotencyKey,{state:"cancelled"});return next;},
  async collectArtifacts(jobId){const job=await restore(jobId);if(!job||job.state!=="succeeded")throw new Error("JOB_NOT_SUCCESSFUL");const provider=providerManager.getProvider(job.providerId);if(!provider)throw new Error("PROVIDER_NOT_FOUND");const artifacts=await provider.collect_artifacts(job.providerRef);if(!Array.isArray(artifacts))throw new Error("PROVIDER_ARTIFACTS_INVALID");if(artifactRegistry){for(const artifact of artifacts){if(!artifact.sourcePath)continue;const stored=await artifactRegistry.put({repository:job.repository,jobId,name:artifact.name,sourcePath:artifact.sourcePath});if(!await artifactRegistry.verify(stored))throw new Error("ARTIFACT_INTEGRITY_FAILED");}}return artifacts;},
  async refreshHealth(){const out=[];for(const p of providerManager.list())out.push({providerId:p.id,...await providerManager.checkHealth(p.id)});return out;},
  get(jobId){return jobs.get(jobId)||null;},
  list(){return [...jobs.values()];},
  async snapshot(){return Object.freeze({jobs:jobs.size,scheduler:await scheduler.snapshot(),resources:resourceManager.snapshot()});}
 });
}
