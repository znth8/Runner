import {readFile,mkdir,appendFile,chmod,stat} from "node:fs/promises";
import {dirname,isAbsolute} from "node:path";
import {assertRunnerOnlyProfiles, RUNNER_REPOSITORY} from "./runner-scope.js";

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
 const webhookPolicyPath=process.env.KIT_RUNNER_WEBHOOK_POLICY_FILE||null;
 const webhookSecretPath=process.env.KIT_RUNNER_GITHUB_WEBHOOK_SECRET_FILE||null;
 if(Boolean(webhookPolicyPath)!==Boolean(webhookSecretPath))throw new Error("WEBHOOK_POLICY_AND_SECRET_MUST_BE_CONFIGURED_TOGETHER");
 if(webhookPolicyPath)throw new Error("PUSH_WEBHOOK_DISABLED_FOR_PERSONAL_OWNER_REPOSITORY");
 let webhookPolicy=null,webhookSecretProvider=null,webhookPort=8787;
 if(webhookPolicyPath){
  if(!isAbsolute(webhookPolicyPath)||!isAbsolute(webhookSecretPath))throw new Error("WEBHOOK_CONFIG_PATHS_MUST_BE_ABSOLUTE");
  webhookPolicy=JSON.parse(await readFile(webhookPolicyPath,"utf8"));
  webhookPort=process.env.KIT_RUNNER_WEBHOOK_PORT?Number(process.env.KIT_RUNNER_WEBHOOK_PORT):8787;
  if(!Number.isInteger(webhookPort)||webhookPort<0||webhookPort>65535)throw new Error("WEBHOOK_PORT_INVALID");
  webhookSecretProvider=async()=>{
   const info=await stat(webhookSecretPath),mode=info.mode&0o777;
   const ownerAccess=process.getuid?.()===info.uid&&(mode&0o400)!==0;
   const groupAccess=(process.getgid?.()===info.gid||process.getgroups?.().includes(info.gid))&&(mode&0o040)!==0;
   if(!info.isFile()||(mode&0o037)!==0||(!ownerAccess&&!groupAccess))throw new Error("GITHUB_WEBHOOK_SECRET_FILE_PERMISSIONS_INVALID");
   const secret=await readFile(webhookSecretPath,"utf8");
   if(Buffer.byteLength(secret)<32)throw new Error("GITHUB_WEBHOOK_SECRET_TOO_SHORT");
   return secret.trim();
  };
 }
 const queuePath=process.env.KIT_RUNNER_QUEUE_FILE||"/var/lib/kit-runner/jobs.json";
 const targets=JSON.parse(await readFile(targetsPath,"utf8"));
 const installations=JSON.parse(await readFile(installationsPath,"utf8"));
 if(!targets||targets.schemaVersion!==1||!Array.isArray(targets.repositories)||!installations||typeof installations!=="object"||Array.isArray(installations))throw new Error("HOST_TARGETS_OR_INSTALLATIONS_INVALID");
 assertRunnerOnlyProfiles(targets.repositories);
 const installationKeys=Object.keys(installations);
 if(installationKeys.length!==1||installationKeys[0]!==RUNNER_REPOSITORY||!/^[0-9]+$/.test(String(installations[RUNNER_REPOSITORY]??"")))throw new Error("RUNNER_GITHUB_APP_INSTALLATION_SCOPE_INVALID");
 for(const p of targets.repositories){if(p.repository!==RUNNER_REPOSITORY||!Array.isArray(p.labels)||!p.labels.includes("runner-self")||p.labels.some(x=>typeof x!=="string"||!/^[A-Za-z0-9_.-]{1,64}$/.test(x))||!Array.isArray(p.allowedEgressHosts)||!p.allowedEgressHosts.length||!Array.isArray(p.allowedWorkflows)||p.allowedWorkflows.length!==1||p.allowedWorkflows[0]!=="runner-host-build.yml"||!Array.isArray(p.allowedRefs)||p.allowedRefs.length!==1||p.allowedRefs[0]!=="main"||!p.resources||!Number.isInteger(p.resources.cpu)||p.resources.cpu<1||p.resources.cpu>16||!Number.isInteger(p.resources.memoryMb)||p.resources.memoryMb<512||p.resources.memoryMb>65536||!Number.isInteger(p.resources.pidsLimit)||p.resources.pidsLimit<32||p.resources.pidsLimit>4096)throw new Error("HOST_REPOSITORY_PROFILE_INVALID");}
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
  privateKeyProvider:async()=>{const info=await stat(privateKeyPath),mode=info.mode&0o777;const ownerAccess=process.getuid?.()===info.uid&&(mode&0o400)!==0;const groupAccess=(process.getgid?.()===info.gid||process.getgroups?.().includes(info.gid))&&(mode&0o040)!==0;if(!info.isFile()||(mode&0o037)!==0||(!ownerAccess&&!groupAccess))throw new Error("GITHUB_APP_PRIVATE_KEY_FILE_PERMISSIONS_INVALID");return readFile(privateKeyPath,"utf8");},
  repositories:targets.repositories.map(profile=>({
   repository:profile.repository,
   labels:profile.labels,
   runnerLabel:profile.labels?.[0],
   resources:profile.resources,
   allowedEgressHosts:profile.allowedEgressHosts,
   allowedWorkflows:profile.allowedWorkflows,
   allowedRefs:profile.allowedRefs
  })),
  audit,
  queuePath,
  ...(webhookPolicy?{webhookPolicy,webhookSecretProvider,webhookHost:"127.0.0.1",webhookPort}:{}),
  runnerImage:process.env.KIT_RUNNER_IMAGE||"kit-github-runner:local",
  gatewayImage:process.env.KIT_EGRESS_IMAGE||"kit-egress-gateway:local",
  maxRunnersPerRepository:1,
  maxQueued:500,
  maxAttempts:3,
  jobMonitorIntervalMs:15000,
  dispatchIntervalMs:5000
 };
}
