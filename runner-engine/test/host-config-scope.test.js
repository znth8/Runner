import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createHostConfig} from "../host-config.example.mjs";

test("host config rejects any target outside the Runner repository",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"runner-host-scope-"));
 const keys=[
  "KIT_RUNNER_TARGETS_FILE","KIT_GITHUB_INSTALLATIONS_FILE","KIT_GITHUB_APP_PRIVATE_KEY_FILE",
  "KIT_RUNNER_AUDIT_FILE","KIT_RUNNER_QUEUE_FILE","KIT_RUNNER_WEBHOOK_POLICY_FILE","KIT_RUNNER_GITHUB_WEBHOOK_SECRET_FILE"
 ];
 const before=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try {
  const targets=join(dir,"targets.json"),installations=join(dir,"installations.json"),privateKey=join(dir,"app.pem");
  await writeFile(targets,JSON.stringify({schemaVersion:1,repositories:[{repository:"znth8/labrun"}]}));
  await writeFile(installations,JSON.stringify({"znth8/labrun":"12345"}));
  await writeFile(privateKey,"not-used-by-config-construction");
  process.env.KIT_RUNNER_TARGETS_FILE=targets;
  process.env.KIT_GITHUB_INSTALLATIONS_FILE=installations;
  process.env.KIT_GITHUB_APP_PRIVATE_KEY_FILE=privateKey;
  process.env.KIT_RUNNER_AUDIT_FILE=join(dir,"audit","events.jsonl");
  process.env.KIT_RUNNER_QUEUE_FILE=join(dir,"queue","jobs.json");
  delete process.env.KIT_RUNNER_WEBHOOK_POLICY_FILE;
  delete process.env.KIT_RUNNER_GITHUB_WEBHOOK_SECRET_FILE;
  await assert.rejects(()=>createHostConfig(),/RUNNER_REPOSITORY_SCOPE_VIOLATION/);
 } finally {
  for(const key of keys){if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];}
  await rm(dir,{recursive:true,force:true});
 }
});
