import {pathToFileURL} from "node:url";
import {resolve,isAbsolute} from "node:path";
import {createGitHubAppInstallationTokenProvider,createGitHubRunnerApi,createGitHubOrgMembershipVerifier} from "./github.js";
import {createGitHubWorkflowDispatcher} from "./dispatcher.js";
import {createDockerRunnerProvider} from "./docker.js";
import {createRunnerManager} from "./manager.js";
import {PersistentJobQueue} from "./persistent-queue.js";
import {createJobLifecycle} from "./jobs.js";
import {createHostDispatchLoop} from "./host-dispatcher.js";
import {createGitHubPushWebhookServer} from "./github-webhook.js";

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
let webhookServer=null;
if(config.webhookPolicy){
 const webhookSecret=await config.webhookSecretProvider();
 const membershipVerifier=createGitHubOrgMembershipVerifier({installationTokenProvider});
 webhookServer=createGitHubPushWebhookServer({
  profiles:config.repositories,policy:config.webhookPolicy,
  installationIdProvider:config.installationIdProvider,membershipVerifier,
  jobs,audit:config.audit,webhookSecret,host:config.webhookHost||"127.0.0.1",port:config.webhookPort??8787
 });
 const listening=await webhookServer.listen();
 await config.audit.write({type:"runner.webhook.started",at:new Date().toISOString(),host:config.webhookHost||"127.0.0.1",port:listening.port});
}

await manager.recover(config.repositories);
jobs.startMonitor({intervalMs:config.jobMonitorIntervalMs||15000});

const hostDispatchLoop=createHostDispatchLoop({
 repositories:config.repositories.map(profile=>({repository:profile.repository,labels:profile.labels,runnerLabel:profile.runnerLabel||profile.labels[0]})),
 manager,
 jobs,
 audit:config.audit
});
hostDispatchLoop.start({intervalMs:config.dispatchIntervalMs||5000});
let stopping=false;
await config.audit.write({type:"runner.daemon.started",at:new Date().toISOString(),repositories:[...profiles.keys()]});

async function shutdown(signal){
 if(stopping)return;
 stopping=true;hostDispatchLoop.stop();jobs.stopMonitor();if(webhookServer)await webhookServer.close();
 await config.audit.write({type:"runner.daemon.stopping",signal,at:new Date().toISOString()});
 await manager.close();
 process.exit(0);
}
process.once("SIGTERM",()=>void shutdown("SIGTERM").catch(()=>process.exit(1)));
process.once("SIGINT",()=>void shutdown("SIGINT").catch(()=>process.exit(1)));
