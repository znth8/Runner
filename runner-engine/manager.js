import { randomUUID } from "node:crypto";
export function createRunnerManager({github,provider,audit,maxRunnersPerRepository=1}={}) {
 if(!github||!provider||!audit||typeof audit.write!=="function")throw new Error("RUNNER_DEPENDENCIES_REQUIRED");
 if(!Number.isInteger(maxRunnersPerRepository)||maxRunnersPerRepository<1||maxRunnersPerRepository>5)throw new Error("INVALID_RUNNER_POOL_SIZE");
 const runners=new Map(),locks=new Set();let closed=false,monitor=null,monitorBusy=false;
 async function record(type,data={}){await audit.write(Object.freeze({type,at:new Date().toISOString(),...data}));}
 async function locked(repo,fn){if(locks.has(repo))throw new Error("REPOSITORY_OPERATION_IN_PROGRESS");locks.add(repo);try{return await fn();}finally{locks.delete(repo);}}
 async function provision(repository,labels=[]) {
  if(closed)throw new Error("RUNNER_MANAGER_CLOSED");
  if(!Array.isArray(labels)||labels.some(x=>typeof x!=="string"||!/^[A-Za-z0-9_.-]{1,64}$/.test(x)))throw new Error("INVALID_RUNNER_LABELS");
  return locked(repository,async()=>{
   const active=[...runners.values()].filter(r=>r.repository===repository&&r.state!=="removed");
   if(active.length>=maxRunnersPerRepository)throw new Error("REPOSITORY_RUNNER_LIMIT");
   const token=await github.createRegistrationToken(repository);
   if(Date.parse(token.expiresAt)<=Date.now())throw new Error("REGISTRATION_TOKEN_EXPIRED");
   const id=randomUUID(),runnerName="kit-"+id.slice(0,8),executionLabel="kit-host-"+id.replace(/-/g,"");
   const assignedLabels=[executionLabel];let instance,remote;
   try {
    instance=await provider.provision({repository,labels:assignedLabels,registrationToken:token.token,runnerName});
    const registrationDeadline=Date.now()+60000;
    while(Date.now()<registrationDeadline){
     try{remote=(await github.listRunners(repository)).find(x=>x.name===instance.name);}catch{}
     if(remote?.status==="online")break;
     await new Promise(resolve=>setTimeout(resolve,1000));
    }
    if(remote?.status!=="online")throw new Error("RUNNER_REGISTRATION_TIMEOUT");
   } catch(error) {
    if(instance){await provider.stop(instance).catch(()=>{});await provider.remove(instance).catch(()=>{});}
    throw error;
   }
   const runner={id,repository,labels:assignedLabels,executionLabel,instance,state:"online",githubRunnerId:remote.id,createdAt:new Date().toISOString(),lastSeenAt:new Date().toISOString()};
   runners.set(id,runner);
   try{await record("runner.provisioned",{runnerId:id,repository,labels:runner.labels});}catch(error){runners.delete(id);await provider.stop(instance).catch(()=>{});await provider.remove(instance).catch(()=>{});throw error;}
   return Object.freeze({...runner,instance:{...instance}});
  });
 }
 async function cleanup(id,reason="requested") {
  const r=runners.get(id);if(!r)return false;
  return locked(r.repository,async()=>{
   r.state="removing";
   try {
    await provider.stop(r.instance);
    const known=await github.listRunners(r.repository);
    const registered=known.find(x=>x.name===r.instance.name);
    if(registered?.id){try{await github.removeRunner(r.repository,registered.id);}catch(error){if(error?.code!=="GITHUB_RUNNER_API_404")throw error;}}
    await provider.remove(r.instance);
    r.state="removed";runners.delete(id);await record("runner.removed",{runnerId:id,repository:r.repository,reason});return true;
   } catch(error) {
    r.state="unhealthy";
    await record("runner.cleanup_failed",{runnerId:id,repository:r.repository,errorCode:String(error?.code||"CLEANUP_FAILED").slice(0,120)});
    throw error;
   }
  });
 }
 async function healthCheck(repository){const out=[];for(const r of runners.values()){if(r.state!=="online"||(repository&&r.repository!==repository))continue;try{const [h,known]=await Promise.all([provider.inspect(r.instance),github.listRunners(r.repository)]);const remote=known.find(x=>x.name===r.instance.name);r.lastSeenAt=new Date().toISOString();r.githubRunnerId=remote?.id;r.state=h.healthy&&remote?.status==="online"?"online":"unhealthy";out.push({runnerId:r.id,state:r.state});if(r.state!=="online")await record("runner.unhealthy",{runnerId:r.id,repository:r.repository});}catch{r.state="unhealthy";out.push({runnerId:r.id,state:r.state});await record("runner.health_check_failed",{runnerId:r.id,repository:r.repository});}}return out;}
 async function recover(repositories=[]) {
  if(typeof provider.listManaged!=="function")throw new Error("RUNNER_PROVIDER_RECOVERY_UNSUPPORTED");
  const managed=await provider.listManaged(),recovered=[];
  for(const instance of managed){
   if(runners.has(instance.id))continue;
   const registered=await github.listRunners(instance.repository);
   const remote=registered.find(x=>x.name===instance.name);
   if(!remote){await provider.remove(instance);await record("runner.orphan_removed",{runnerId:instance.id,repository:instance.repository});continue;}
   const health=await provider.inspect(instance);
   const recoveredLabels=Array.isArray(remote.labels)?remote.labels.map(x=>x.name):[],executionLabel=recoveredLabels.find(label=>/^kit-host-[a-f0-9]{32}$/.test(label))||null;
   const profile=repositories.find(item=>item.repository===instance.repository);
   const hasSharedProfileLabel=Boolean(profile?.labels?.some(label=>recoveredLabels.includes(label)));
   const runner={id:instance.id,repository:instance.repository,labels:recoveredLabels,executionLabel,instance,state:executionLabel&&!hasSharedProfileLabel&&health.healthy&&remote.status==="online"?"online":"unhealthy",createdAt:new Date().toISOString(),lastSeenAt:new Date().toISOString(),githubRunnerId:remote.id};
   runners.set(runner.id,runner);recovered.push({runnerId:runner.id,repository:runner.repository,state:runner.state});
   await record("runner.recovered",{runnerId:runner.id,repository:runner.repository,state:runner.state});
  }
  for(const profile of repositories){
   const localNames=new Set([...runners.values()].filter(r=>r.repository===profile.repository).map(r=>r.instance.name));
   const remote=await github.listRunners(profile.repository);
   for(const runner of remote){if(!/^kit-[a-f0-9]{8}$/.test(runner.name)||localNames.has(runner.name)||runner.status!=="offline")continue;await github.removeRunner(profile.repository,runner.id);await record("runner.stale_registration_removed",{repository:profile.repository,runnerId:runner.id,runnerName:runner.name});}
  }
  return recovered;
 }
 async function reconcileRepository(repository,labels=[],desired=1) {
  if(!Number.isInteger(desired)||desired<0||desired>maxRunnersPerRepository)throw new Error("INVALID_DESIRED_RUNNER_COUNT");
  const health=await healthCheck(repository);
  const broken=[...runners.values()].filter(r=>r.repository===repository&&r.state==="unhealthy");
  for(const r of broken)await cleanup(r.id,"automatic-replacement");
  let active=[...runners.values()].filter(r=>r.repository===repository&&r.state==="online");
  while(active.length>desired){await cleanup(active.pop().id,"pool-scale-down");}
  while(active.length<desired){await provision(repository,labels);active=[...runners.values()].filter(r=>r.repository===repository&&r.state==="online");}
  return Object.freeze({repository,desired,online:active.length,health});
 }
 function startMonitor({intervalMs=30000,repositories=[]}={}) {
  if(closed)throw new Error("RUNNER_MANAGER_CLOSED");
  if(monitor)throw new Error("RUNNER_MONITOR_ALREADY_RUNNING");
  if(!Number.isInteger(intervalMs)||intervalMs<5000||intervalMs>300000)throw new Error("INVALID_MONITOR_INTERVAL");
  if(!Array.isArray(repositories)||repositories.some(x=>!x||typeof x.repository!=="string"||!Array.isArray(x.labels)||!Number.isInteger(x.desired)))throw new Error("INVALID_MONITOR_REPOSITORIES");
  monitor=setInterval(async()=>{if(monitorBusy||closed)return;monitorBusy=true;try{for(const item of repositories)await reconcileRepository(item.repository,item.labels,item.desired);}catch(error){await record("runner.monitor_error",{errorCode:String(error?.code||"MONITOR_FAILED").slice(0,120)}).catch(()=>{});}finally{monitorBusy=false;}},intervalMs);
  monitor.unref?.();
  return Object.freeze({started:true,intervalMs});
 }
 function stopMonitor(){if(!monitor)return false;clearInterval(monitor);monitor=null;return true;}
 return Object.freeze({provision,cleanup,healthCheck,recover,reconcileRepository,startMonitor,stopMonitor,list:({repository}={})=>[...runners.values()].filter(r=>!repository||r.repository===repository).map(r=>Object.freeze({...r,instance:{...r.instance}})),async close(){closed=true;stopMonitor();const failures=[];for(const id of [...runners.keys()]){try{await cleanup(id,"manager-shutdown");}catch(error){failures.push({runnerId:id,errorCode:String(error?.code||error?.message||"CLEANUP_FAILED")});}}if(failures.length)throw Object.assign(new Error("RUNNER_SHUTDOWN_CLEANUP_INCOMPLETE"),{failures});}});
}