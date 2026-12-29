import {createAuditLog} from "./telemetry.js";
import {createGitHubActionsProvider} from "./provider-github-actions.js";
import {createCloudflareWorkersBuildsProvider} from "./provider-cloudflare.js";
import {createCircleCIProvider} from "./provider-circleci.js";
import {createLocalRunnerProvider} from "./provider-local.js";
export async function createUniversalConfig(){
 const disabled=()=>{throw new Error("PROVIDER_CREDENTIALS_NOT_CONFIGURED");};
 return {
  queuePath:"/var/lib/kit-runner/universal-queue.json",
  auditPath:"/var/log/kit-runner/universal-audit.jsonl",
  audit:createAuditLog({filePath:"/var/log/kit-runner/universal-audit.jsonl"}),
  pollIntervalMs:5000,
  maxQueued:1000,
  resourceLimits:{cpu:4,memoryMb:8192,pids:512,concurrency:2},
  providers:[
   {id:"github-actions",enabled:false,freeTierVerified:false,estimatedCostMinor:null,adapter:createGitHubActionsProvider({enabled:false,freeTierVerified:false,estimatedCostMinor:null,dispatcher:{dispatch:disabled,getRun:disabled,cancelRun:disabled}})},
   {id:"cloudflare-workers-builds",enabled:false,freeTierVerified:false,estimatedCostMinor:null,adapter:createCloudflareWorkersBuildsProvider({enabled:false,freeTierVerified:false,estimatedCostMinor:null,credentialProvider:disabled})},
   {id:"circleci",enabled:false,freeTierVerified:false,estimatedCostMinor:null,adapter:createCircleCIProvider({enabled:false,freeTierVerified:false,estimatedCostMinor:null,credentialProvider:disabled,projectSlug:"gh/example/example"})},
   {id:"local-runner",enabled:false,freeTierVerified:false,estimatedCostMinor:null,adapter:createLocalRunnerProvider({enabled:false,freeTierVerified:false,estimatedCostMinor:null,transport:disabled})}
  ],
  repositories:[{repository:"znth8/Runner",commands:["build","test"],allowUntrusted:false}],
  repositoryPolicies:{"znth8/Runner":{allowUntrusted:false,secretsAvailable:false}},
  quotaLimits:{}
 };
}
