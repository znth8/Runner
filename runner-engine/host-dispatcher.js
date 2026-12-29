import {assertRunnerOnlyProfiles} from "./runner-scope.js";

export function createHostDispatchLoop({repositories,manager,jobs,audit}={}) {
 if(!Array.isArray(repositories)||!repositories.length||!manager||!jobs||!audit||typeof audit.write!=="function")throw new Error("HOST_DISPATCH_DEPENDENCIES_REQUIRED");
 assertRunnerOnlyProfiles(repositories);
 const profiles=repositories.map(profile=>{
  if(!profile||typeof profile.repository!=="string"||!Array.isArray(profile.labels)||!profile.labels.length)throw new Error("HOST_DISPATCH_PROFILE_INVALID");
  return Object.freeze({...profile});
 });
 let busy=false,stopped=false,timer=null;
 const recordFailure=async(profile,error)=>{try{await audit.write({type:"runner.repository_dispatch_error",at:new Date().toISOString(),repository:profile.repository,errorCode:String(error?.code||"DISPATCH_FAILED").slice(0,120)});}catch{}};
 async function tick(){
  if(busy||stopped)return false;
  busy=true;
  try{
   if(typeof jobs.expireStale==="function"){
    try{await jobs.expireStale();}
    catch(error){try{await audit.write({type:"runner.job_expiration_sweep_failed",at:new Date().toISOString(),errorCode:String(error?.code||"EXPIRATION_SWEEP_FAILED").slice(0,120)});}catch{}}
   }
   for(const profile of profiles){
    try{
     const current=await jobs.list({repository:profile.repository});
     for(const active of current.filter(job=>["dispatching","running"].includes(job.state)))await jobs.reconcile(active.id);
     const latest=await jobs.list({repository:profile.repository});
     const inFlight=latest.some(job=>["dispatching","running"].includes(job.state));
     const queued=latest.filter(job=>job.state==="queued");
     if(inFlight){
      await manager.healthCheck(profile.repository);
      const unhealthy=manager.list({repository:profile.repository}).filter(r=>r.state!=="online"||!/^kit-host-[a-f0-9]{32}$/.test(r.executionLabel||""));
      for(const runner of unhealthy)await manager.cleanup(runner.id,"inflight-job-worker-unhealthy");
      continue;
     }
     if(!queued.length){
      await manager.reconcileRepository(profile.repository,profile.labels,0);
      continue;
     }
     await manager.reconcileRepository(profile.repository,profile.labels,1);
     const worker=manager.list({repository:profile.repository}).find(r=>r.state==="online"&&/^kit-host-[a-f0-9]{32}$/.test(r.executionLabel||""));
     if(!worker)continue;
     await jobs.dispatchNext({repository:profile.repository,runnerLabel:profile.runnerLabel||profile.labels[0],executionLabel:worker.executionLabel});
    }catch(error){await recordFailure(profile,error);}
   }
   return true;
  }finally{busy=false;}
 }
 return Object.freeze({
  tick,
  start({intervalMs=5000}={}){
   if(stopped)throw new Error("HOST_DISPATCH_LOOP_STOPPED");
   if(timer)throw new Error("HOST_DISPATCH_LOOP_ALREADY_STARTED");
   if(!Number.isInteger(intervalMs)||intervalMs<1000||intervalMs>300000)throw new Error("HOST_DISPATCH_INTERVAL_INVALID");
   timer=setInterval(()=>{void tick();},intervalMs);timer.unref?.();
   return Object.freeze({started:true,intervalMs});
  },
  stop(){stopped=true;if(!timer)return false;clearInterval(timer);timer=null;return true;}
 });
}
