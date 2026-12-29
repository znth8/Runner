import {JobQueue} from "./queue.js";

const mapConclusion=value=>value==="success"?"succeeded":value==="cancelled"?"cancelled":"failed";
export function createJobLifecycle({queue=new JobQueue(),dispatcher,audit,maxAttempts=3}={}) {
 if(!dispatcher||typeof dispatcher.dispatch!=="function"||typeof dispatcher.listRuns!=="function"||!audit||typeof audit.write!=="function")throw new Error("JOB_LIFECYCLE_DEPENDENCIES_REQUIRED");
 if(!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>5)throw new Error("INVALID_RETRY_LIMIT");
 let monitor=null,monitorBusy=false;
 async function record(type,job,details={}){await audit.write(Object.freeze({type,jobId:job.id,repository:job.repository,at:new Date().toISOString(),...details}));}
 return Object.freeze({
  startMonitor({intervalMs=15000}={}) {
   if(monitor)throw new Error("JOB_MONITOR_ALREADY_RUNNING");
   if(!Number.isInteger(intervalMs)||intervalMs<5000||intervalMs>300000)throw new Error("INVALID_JOB_MONITOR_INTERVAL");
   monitor=setInterval(async()=>{if(monitorBusy)return;monitorBusy=true;try{const active=[...(await queue.list({state:"dispatching"})),...(await queue.list({state:"running"}))];for(const job of active)await this.reconcile(job.id);await this.expireStale();}catch(error){try{await audit.write({type:"job.monitor_error",at:new Date().toISOString(),errorCode:String(error?.code||"JOB_MONITOR_FAILED").slice(0,120)});}catch{}}finally{monitorBusy=false;}},intervalMs);
   monitor.unref?.();return Object.freeze({started:true,intervalMs});
  },
  stopMonitor(){if(!monitor)return false;clearInterval(monitor);monitor=null;return true;},
  async enqueue(input){const job=await queue.enqueue(input);await record("job.queued",job,{workflow:job.workflow,ref:job.ref,labels:job.labels});return job;},
  async get(id){return await queue.get(id);},
  async list(filter){return await queue.list(filter);},
  async dispatchNext({repository,runnerLabel,executionLabel}={}) {
   if(!/^kit-host-[a-f0-9]{32}$/.test(executionLabel??""))throw new Error("RUNNER_HOST_EXECUTION_LABEL_REQUIRED");
   const job=await queue.claim(repository);if(!job)return null;
   if(job.labels.length&&!job.labels.includes(runnerLabel)){const rejected=await queue.transition(job.id,"failed",{lastErrorCode:"RUNNER_LABEL_MISMATCH"});await record("job.dispatch_rejected",rejected,{runnerLabel});return rejected;}
   let accepted;
   try {
    const existing=typeof dispatcher.findRun==="function"
     ?await dispatcher.findRun({repository:job.repository,workflow:job.workflow,branch:job.ref,displayTitle:job.id})
     :null;
    if(existing){
     const recovered=await queue.transition(job.id,"dispatching",{externalRunId:String(existing.id),externalRunUrl:String(existing.htmlUrl||"")});
     await record("job.dispatch_recovered",recovered,{externalRunId:String(existing.id)});
     return Object.freeze({job:recovered,accepted:Object.freeze({accepted:true,recovered:true,runId:String(existing.id)})});
    }
    accepted=await dispatcher.dispatch({repository:job.repository,workflow:job.workflow,ref:job.ref,runnerLabel:executionLabel,baseRunnerLabel:runnerLabel,inputs:{kit_job_id:job.id}});
   } catch(error) {
    const state=job.attempts<maxAttempts?"queued":"failed";
    const next=await queue.transition(job.id,state,{lastErrorCode:String(error?.code||"DISPATCH_FAILED").slice(0,120)});
    await record("job.dispatch_failed",next,{attempt:job.attempts,errorCode:next.lastErrorCode,requeued:state==="queued"});
    return next;
   }
   await record("job.dispatched",job,{runnerLabel:executionLabel,baseRunnerLabel:runnerLabel,acceptedAt:accepted.acceptedAt});
   return Object.freeze({job:await queue.get(job.id),accepted});
  },
  async reconcile(jobId) {
   const job=await queue.get(jobId);if(!job)throw new Error("JOB_NOT_FOUND");
   if(!["dispatching","running"].includes(job.state))return job;
   const run=job.externalRunId&&typeof dispatcher.getRun==="function"
    ?await dispatcher.getRun({repository:job.repository,workflow:job.workflow,runId:job.externalRunId})
    :(await dispatcher.listRuns({repository:job.repository,workflow:job.workflow,branch:job.ref})).find(item=>item.displayTitle===job.id);
   if(!run)return job;
   if(run.status==="queued") {
    if(!job.externalRunId){const next=await queue.transition(jobId,"dispatching",{externalRunId:String(run.id),externalRunUrl:run.htmlUrl});await record("job.waiting_for_runner",next,{externalRunId:String(run.id)});return next;}
    return job;
   }
   if(run.status==="in_progress") {
    if(job.state==="dispatching") {const next=await queue.transition(jobId,"running",{externalRunId:String(run.id),externalRunUrl:run.htmlUrl});await record("job.running",next,{externalRunId:String(run.id)});return next;}
    return job;
   }
   if(run.status==="completed") {
    if(job.state==="dispatching")await queue.transition(jobId,"running",{externalRunId:String(run.id),externalRunUrl:run.htmlUrl});
    const next=await queue.transition(jobId,mapConclusion(run.conclusion),{externalRunId:String(run.id),externalRunUrl:run.htmlUrl,conclusion:run.conclusion});
    await record("job.completed",next,{externalRunId:run.id,conclusion:run.conclusion});return next;
   }
   return job;
  },
  async expireStale(now=Date.now()) {
   const jobs=await queue.list(),expired=[];
   for(const job of jobs){
    const createdAt=Date.parse(job.createdAt),age=Number.isFinite(createdAt)?Math.max(0,now-createdAt):0;
    if(job.state==="dispatching"&&!job.externalRunId){
     const updatedAt=Date.parse(job.updatedAt),dispatchAge=Number.isFinite(updatedAt)?now-updatedAt:Infinity;
     if(dispatchAge>120000){
      const next=await queue.transition(job.id,"failed",{lastErrorCode:"WORKFLOW_RUN_NOT_VISIBLE"});await record("job.dispatch_visibility_timeout",next);expired.push(next);
     }
     continue;
    }
    if(!["queued","dispatching","running"].includes(job.state)||age<=job.timeoutMs)continue;
    if(job.state==="queued"){
     const next=await queue.transition(job.id,"timed_out",{lastErrorCode:"RUNNER_CAPACITY_TIMEOUT"});await record("job.timed_out",next,{phase:"waiting_for_runner"});expired.push(next);continue;
    }
    try{
     if(!job.externalRunId||typeof dispatcher.cancelRun!=="function")throw new Error("REMOTE_RUN_CANCELLATION_UNAVAILABLE");
     await dispatcher.cancelRun({repository:job.repository,workflow:job.workflow,runId:job.externalRunId});
     const code=job.state==="dispatching"?"RUNNER_START_TIMEOUT":"JOB_TIMEOUT";
     const next=await queue.transition(job.id,"timed_out",{lastErrorCode:code});
     await record("job.timed_out",next,{externalRunId:job.externalRunId,phase:job.state==="dispatching"?"waiting_for_runner":"executing"});expired.push(next);
    }catch(error){await record("job.timeout_cancel_failed",job,{errorCode:String(error?.code||"CANCEL_FAILED").slice(0,120)});}
   }
   return expired;
  },
  async cancel(jobId) {
   const job=await queue.get(jobId);if(!job)throw new Error("JOB_NOT_FOUND");
   if(job.state==="queued") {const next=await queue.transition(jobId,"cancelled");await record("job.cancelled",next);return next;}
   if(["dispatching","running"].includes(job.state)&&job.externalRunId&&typeof dispatcher.cancelRun==="function"){await dispatcher.cancelRun({repository:job.repository,workflow:job.workflow,runId:job.externalRunId});const next=await queue.transition(jobId,"cancelled");await record("job.cancelled",next,{externalRunId:job.externalRunId});return next;}
   throw new Error("REMOTE_JOB_CANCELLATION_UNAVAILABLE");
  }
 });
}
