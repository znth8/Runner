import {readFile,mkdir,appendFile,chmod,stat} from "node:fs/promises";
import {dirname,isAbsolute} from "node:path";

function requiredPath(name) {
 const value=process.env[name];
 if(!value||!isAbsolute(value))throw new Error(name+"_MUST_BE_ABSOLUTE");
 return value;
}
export async function createHostConfig() {
 const targetsPath=requiredPath("KIT_RUNNER_TARGETS_FILE");
 const installationsPath=requiredPath("KIT_GITHUB_INSTALLATIONS_FILE");
 const privateKeyPath=requiredPath("KIT_GITHUB_APP_PRIVATE_KEY_FILE");
 const auditPath=requiredPath("KIT_RUNNER_AUDIT_FILE");
 const queuePath=process.env.KIT_RUNNER_QUEUE_FILE||"/var/lib/kit-runner/jobs.json";
 const targets=JSON.parse(await readFile(targetsPath,"utf8"));
 const installations=JSON.parse(await readFile(installationsPath,"utf8"));
 if(!Array.isArray(targets.repositories)||!targets.repositories.length||!installations||typeof installations!=="object")throw new Error("HOST_TARGETS_OR_INSTALLATIONS_INVALID");
 for(const p of targets.repositories){if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(p.repository??"")||!Array.isArray(p.labels)||!p.labels.length||p.labels.some(x=>typeof x!=="string"||!/^[A-Za-z0-9_.-]{1,64}$/.test(x))||!Array.isArray(p.allowedEgressHosts)||!p.allowedEgressHosts.length||!Array.isArray(p.allowedWorkflows)||!p.allowedWorkflows.length||p.allowedWorkflows.some(x=>typeof x!=="string"||!/^[A-Za-z0-9_.-]+\.ya?ml$/.test(x))||!Number.isInteger(p.desiredRunners)||p.desiredRunners<0||p.desiredRunners>1||!p.resources||!Number.isInteger(p.resources.cpu)||p.resources.cpu<1||p.resources.cpu>16||!Number.isInteger(p.resources.memoryMb)||p.resources.memoryMb<512||p.resources.memoryMb>65536||!Number.isInteger(p.resources.pidsLimit)||p.resources.pidsLimit<32||p.resources.pidsLimit>4096||!/^\d+$/.test(String(installations[p.repository]??"")))throw new Error("HOST_REPOSITORY_PROFILE_INVALID");}
 await mkdir(dirname(auditPath),{recursive:true,mode:0o700});
 const audit={
  async write(event) {
   await appendFile(auditPath,JSON.stringify(event)+"\n",{encoding:"utf8",mode:0o600});
   await chmod(auditPath,0o600);
  }
 };
 return {
  appId:process.env.KIT_GITHUB_APP_ID,
  installationIdProvider:async({repository})=>installations[repository],
  privateKeyProvider:async()=>{const info=await stat(privateKeyPath);if(!info.isFile()||(info.mode&0o077)!==0)throw new Error("GITHUB_APP_PRIVATE_KEY_FILE_PERMISSIONS_INVALID");return readFile(privateKeyPath,"utf8");},
  repositories:targets.repositories.map(profile=>({
   repository:profile.repository,
   labels:profile.labels,
   runnerLabel:profile.labels?.[0],
   desiredRunners:profile.desiredRunners,
   resources:profile.resources,
   allowedEgressHosts:profile.allowedEgressHosts,
   allowedWorkflows:profile.allowedWorkflows
  })),
  audit,
  queuePath,
  runnerImage:process.env.KIT_RUNNER_IMAGE||"kit-github-runner:local",
  gatewayImage:process.env.KIT_EGRESS_IMAGE||"kit-egress-gateway:local",
  maxRunnersPerRepository:1,
  maxQueued:500,
  maxAttempts:3,
  runnerMonitorIntervalMs:30000,
  jobMonitorIntervalMs:15000,
  dispatchIntervalMs:5000
 };
}
