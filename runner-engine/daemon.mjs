import {pathToFileURL} from "node:url";
import {resolve,isAbsolute} from "node:path";
import {createGitHubAppInstallationTokenProvider,createGitHubRunnerApi} from "./github.js";
import {createGitHubWorkflowDispatcher} from "./dispatcher.js";
import {createDockerRunnerProvider} from "./docker.js";
import {createRunnerManager} from "./manager.js";
import {PersistentJobQueue} from "./persistent-queue.js";
import {createJobLifecycle} from "./jobs.js";

const configPath=process.env.KIT_RUNNER_HOST_CONFIG;
if(!configPath||!isAbsolute(configPath))throw new Error("ABSOLUTE_HOST_CONFIG_PATH_REQUIRED");
const configModule=await import(pathToFileURL(resolve(configPath)).href);
if(typeof configModule.createHostConfig!=="function")throw new Error("HOST_CONFIG_FACTORY_REQUIRED");
const config=await configModule.createHostConfig();
if(!config||!Array.isArray(config.repositories)||!config.repositories.length||!config.audit||typeof config.audit.write!=="function")throw new Error("HOST_CONFIG_INVALID");

const profiles=new Map(config.repositories.map(profile=>[profile.repository,profile]));
if(profiles.size!==config.repositories.length)throw new Error("DUPLICATE_REPOSITORY_PROFILE");
const installationTokenProvider=createGitHubAppInstallationTokenProvider({
 appId:config.appId,
 installationIdProvider:config.installationIdProvider,
 privateKeyProvider:config.privateKeyProvider
});
const github=createGitHubRunnerApi({installationTokenProvider});
const dispatcher=createGitHubWorkflowDispatcher({
 installationTokenProvider,
 allowedRepositories:[...profiles.keys()],
 allowedLabels:Object.fromEntries(config.repositories.map(x=>[x.repository,x.labels])),
 allowedWorkflows:Object.fromEntries(config.repositories.map(x=>[x.repository,x.allowedWorkflows]))
});
const provider=createDockerRunnerProvider({
 image:config.runnerImage||"kit-github-runner:local",
 gatewayImage:config.gatewayImage||"kit-egress-gateway:local",
 ...(config.docker||{}),
 resourcesForRepository:repository=>profiles.get(repository)?.resources||{},
 allowedHostsForRepository:repository=>profiles.get(repository)?.allowedEgressHosts||[]
});
const manager=createRunnerManager({github,provider,audit:config.audit,maxRunnersPerRepository:config.maxRunnersPerRepository||1});
const queue=await PersistentJobQueue.open({filePath:config.queuePath||"/var/lib/kit-runner/jobs.json",maxQueued:config.maxQueued||500});
const jobs=createJobLifecycle({queue,dispatcher,audit:config.audit,maxAttempts:config.maxAttempts||3});

await manager.recover(config.repositories);
jobs.startMonitor({intervalMs:config.jobMonitorIntervalMs||15000});

let dispatchBusy=false,stopping=false;
const dispatchTimer=setInterval(async()=>{
 if(dispatchBusy||stopping)return;
 dispatchBusy=true;
 try{
  for(const profile of config.repositories){
   try{
    const current=await jobs.list({repository:profile.repository});
    for(const active of current.filter(job=>["dispatching","running"].includes(job.state))){
     await jobs.reconcile(active.id);
    }
    const latest=await jobs.list({repository:profile.repository});
    const inFlight=latest.some(job=>["dispatching","running"].includes(job.state));
    const queued=latest.filter(job=>job.state==="queued");
    if(inFlight){
     await manager.healthCheck();
     const healthy=manager.list({repository:profile.repository}).some(r=>r.state==="online"&&/^kit-host-[a-f0-9]{32}$/.test(r.executionLabel||""));
     await manager.reconcileRepository(profile.repository,profile.labels,healthy?1:0);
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
   }catch(error){
    try{await config.audit.write({type:"runner.repository_dispatch_error",at:new Date().toISOString(),repository:profile.repository,errorCode:String(error?.code||"DISPATCH_FAILED").slice(0,120)});}catch{}
   }
  }
 }finally{dispatchBusy=false;}
},config.dispatchIntervalMs||5000);
dispatchTimer.unref?.();
await config.audit.write({type:"runner.daemon.started",at:new Date().toISOString(),repositories:[...profiles.keys()]});

async function shutdown(signal){
 if(stopping)return;
 stopping=true;clearInterval(dispatchTimer);jobs.stopMonitor();
 await config.audit.write({type:"runner.daemon.stopping",signal,at:new Date().toISOString()});
 await manager.close();
 process.exit(0);
}
process.once("SIGTERM",()=>void shutdown("SIGTERM").catch(()=>process.exit(1)));
process.once("SIGINT",()=>void shutdown("SIGINT").catch(()=>process.exit(1)));
