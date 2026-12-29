import {readFile} from "node:fs/promises";
const status=JSON.parse(await readFile(new URL("./build-status.json",import.meta.url),"utf8"));
if(![1,2,3].includes(status.schemaVersion)||!Array.isArray(status.requirements)||status.requirements.length===0)throw new Error("BUILD_STATUS_INVALID");
const allowed=new Set(["DONE","PARTIAL","BLOCKED","NOT TESTED"]);
for(const item of status.requirements){if(typeof item.id!=="string"||!allowed.has(item.status))throw new Error("BUILD_STATUS_ENTRY_INVALID");}
const done=status.requirements.filter(x=>x.status==="DONE").length;
const percent=Math.floor(done/status.requirements.length*100);
const complete=done===status.requirements.length;
const externalGates=Array.isArray(status.externalGates)?status.externalGates:[];
console.log(JSON.stringify({scope:status.scope,implementation:{done,total:status.requirements.length,percent,gate:complete?"BUILD_100":"BUILD_INCOMPLETE",unfinished:status.requirements.filter(x=>x.status!=="DONE")},externalGates,testsAllowed:complete},null,2));
if(!complete)process.exitCode=2;
