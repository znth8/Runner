import {pathToFileURL} from "node:url";
import {resolve,isAbsolute} from "node:path";
import {createGitHubAppInstallationTokenProvider} from "./github.js";
import {createGitHubWorkflowDispatcher} from "./dispatcher.js";
import {PersistentJobQueue} from "./persistent-queue.js";
import {createJobLifecycle} from "./jobs.js";

function flags(args) {
 const out={};
 for(let i=0;i<args.length;i++){const key=args[i];if(!key.startsWith("--")||i+1>=args.length)throw new Error("INVALID_CLI_ARGUMENTS");out[key.slice(2)]=args[++i];}
 return out;
}
const configPath=process.env.KIT_RUNNER_HOST_CONFIG;
if(!configPath||!isAbsolute(configPath))throw new Error("ABSOLUTE_HOST_CONFIG_PATH_REQUIRED");
const module=await import(pathToFileURL(resolve(configPath)).href),config=await module.createHostConfig();
const profiles=new Map(config.repositories.map(p=>[p.repository,p]));
const installationTokenProvider=createGitHubAppInstallationTokenProvider({appId:config.appId,installationIdProvider:config.installationIdProvider,privateKeyProvider:config.privateKeyProvider});
const dispatcher=createGitHubWorkflowDispatcher({
 installationTokenProvider,
 allowedRepositories:[...profiles.keys()],
 allowedLabels:Object.fromEntries(config.repositories.map(p=>[p.repository,p.labels])),
 allowedWorkflows:Object.fromEntries(config.repositories.map(p=>[p.repository,p.allowedWorkflows]))
});
const queue=await PersistentJobQueue.open({filePath:config.queuePath||"/var/lib/kit-runner/jobs.json",maxQueued:config.maxQueued||500});
const jobs=createJobLifecycle({queue,dispatcher,audit:config.audit,maxAttempts:config.maxAttempts||3});
const command=process.argv[2];
if(command==="enqueue") {
 const args=flags(process.argv.slice(3)),profile=profiles.get(args.repo);
 if(!profile)throw new Error("REPOSITORY_NOT_ALLOWED");
 const workflow=args.workflow,ref=args.ref||"main",label=args.label||profile.runnerLabel||profile.labels[0];
 if(!profile.allowedWorkflows.includes(workflow))throw new Error("WORKFLOW_NOT_ALLOWED");
 if(!Array.isArray(profile.allowedRefs)||!profile.allowedRefs.includes(ref))throw new Error("RUNNER_REF_NOT_ALLOWED");
 if(!profile.labels.includes(label))throw new Error("RUNNER_LABEL_NOT_ALLOWED");
 const timeoutMs=args["timeout-ms"]?Number(args["timeout-ms"]):30*60_000;
 const job=await jobs.enqueue({repository:args.repo,workflow,ref,labels:[label],timeoutMs,...(args["idempotency-key"]?{idempotencyKey:args["idempotency-key"]}:{})});
 console.log(JSON.stringify({queued:true,id:job.id,repository:job.repository,workflow:job.workflow,ref:job.ref,runnerLabel:label},null,2));
} else if(command==="list") {
 const args=flags(process.argv.slice(3)),items=await jobs.list({repository:args.repo,state:args.state});
 console.log(JSON.stringify(items,null,2));
} else if(command==="get") {
 const id=process.argv[3];if(!id)throw new Error("JOB_ID_REQUIRED");
 const job=await jobs.get(id);if(!job)throw new Error("JOB_NOT_FOUND");console.log(JSON.stringify(job,null,2));
} else if(command==="cancel") {
 const id=process.argv[3];if(!id)throw new Error("JOB_ID_REQUIRED");
 console.log(JSON.stringify(await jobs.cancel(id),null,2));
} else {
 console.error("Usage: node runnerctl.mjs enqueue --repo OWNER/REPO --workflow FILE.yml --ref main --label LABEL [--timeout-ms N] [--idempotency-key KEY]");
 console.error("       node runnerctl.mjs list [--repo OWNER/REPO] [--state queued|dispatching|running|succeeded|failed|cancelled|timed_out]");
 console.error("       node runnerctl.mjs get JOB_ID");
 console.error("       node runnerctl.mjs cancel JOB_ID");
 process.exitCode=2;
}
