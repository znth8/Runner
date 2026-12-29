import {pathToFileURL} from "node:url";
import {resolve,isAbsolute} from "node:path";
import {PersistentPriorityScheduler} from "./persistent-scheduler.js";
import {normalizeJob} from "./protocol.js";
import {assertRunnerOnlyProfiles} from "./runner-scope.js";
const configPath=process.env.KIT_UNIVERSAL_CONFIG;
if(!configPath||!isAbsolute(configPath))throw new Error("ABSOLUTE_UNIVERSAL_CONFIG_REQUIRED");
const module=await import(pathToFileURL(resolve(configPath)).href),config=await module.createUniversalConfig();
assertRunnerOnlyProfiles(config.repositories);
const profiles=new Map(config.repositories.map(p=>[p.repository,p]));
const scheduler=await PersistentPriorityScheduler.open({filePath:config.queuePath||"/var/lib/kit-runner/universal-queue.json",maxQueued:config.maxQueued||1000});
const command=process.argv[2];
if(command==="enqueue"){
 const input=normalizeJob(JSON.parse(process.argv[3]||"{}")),profile=profiles.get(input.repository);
 if(!profile)throw new Error("REPOSITORY_NOT_REGISTERED");
 if(!profile.commands.includes(input.command.name))throw new Error("REPOSITORY_COMMAND_NOT_ALLOWED");
 if(input.trustLevel==="untrusted"&&profile.allowUntrusted!==true)throw new Error("UNTRUSTED_JOB_DENIED");
 if(input.costPolicy!=="zero")throw new Error("COST_POLICY_MUST_BE_ZERO");
 const result=await scheduler.enqueue(input,{priority:Number(process.argv[4]||0)});
 console.log(JSON.stringify({accepted:true,...result},null,2));
}
else if(command==="list")console.log(JSON.stringify(await scheduler.snapshot(),null,2));
else if(command==="get"){const id=process.argv[3];if(!id)throw new Error("JOB_ID_REQUIRED");const items=await scheduler.snapshot(),item=items.find(x=>x.job.id===id);if(!item)throw new Error("JOB_NOT_FOUND");console.log(JSON.stringify(item,null,2));}
else if(command==="cancel"){const id=process.argv[3];if(!id)throw new Error("JOB_ID_REQUIRED");const items=await scheduler.snapshot(),item=items.find(x=>x.job.id===id);if(!item)throw new Error("JOB_NOT_FOUND");if(!["queued","claimed"].includes(item.state))throw new Error("ACTIVE_PROVIDER_JOB_REQUIRES_DAEMON_CANCELLATION");await scheduler.complete(item.job.idempotencyKey);console.log(JSON.stringify({cancelled:true,id},null,2));}
else {console.error("Usage: node universal-runnerctl.mjs enqueue JOB_JSON [PRIORITY] | list | get JOB_ID | cancel JOB_ID");process.exitCode=2;}
