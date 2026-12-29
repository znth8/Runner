import {randomUUID} from "node:crypto";
import {mkdir,readFile,open,rename,chmod,rm,stat} from "node:fs/promises";
import {dirname,isAbsolute} from "node:path";

const TERMINAL=new Set(["succeeded","failed","cancelled","timed_out"]);
const TRANSITIONS={queued:new Set(["dispatching","cancelled","timed_out"]),dispatching:new Set(["dispatching","running","queued","failed","cancelled","timed_out"]),running:new Set(["succeeded","failed","cancelled","timed_out"])};
const DETAIL_KEYS=new Set(["lastErrorCode","externalRunId","externalRunUrl","conclusion"]);
const validRepo=value=>/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value??"");
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

export class PersistentJobQueue {
 #jobs=new Map();#order=[];#maxQueued;#maxHistory;#filePath;#tail=Promise.resolve();
 static async open({filePath,maxQueued=500,maxHistory=2000}={}) {
  if(typeof filePath!=="string"||!isAbsolute(filePath))throw new Error("ABSOLUTE_QUEUE_PATH_REQUIRED");
  if(!Number.isInteger(maxQueued)||maxQueued<1||maxQueued>10000||!Number.isInteger(maxHistory)||maxHistory<100||maxHistory>10000)throw new Error("INVALID_QUEUE_LIMIT");
  await mkdir(dirname(filePath),{recursive:true,mode:0o700});await chmod(dirname(filePath),0o700);
  const queue=new PersistentJobQueue(filePath,maxQueued,maxHistory);await queue.#reload();queue.#pruneHistory();
  await chmod(filePath,0o600).catch(error=>{if(error?.code!=="ENOENT")throw error;});
  return queue;
 }
 constructor(filePath,maxQueued,maxHistory){this.#filePath=filePath;this.#maxQueued=maxQueued;this.#maxHistory=maxHistory;}
 #pruneHistory(){const terminal=[...this.#jobs.values()].filter(job=>TERMINAL.has(job.state)).sort((a,b)=>Date.parse(a.updatedAt)-Date.parse(b.updatedAt));while(terminal.length>this.#maxHistory){const oldest=terminal.shift();this.#jobs.delete(oldest.id);}}
 async #reload(){
  let state;
  try{state=JSON.parse(await readFile(this.#filePath,"utf8"));}
  catch(error){if(error?.code==="ENOENT"){this.#jobs.clear();this.#order=[];return;}throw error;}
  if(state.schemaVersion!==1||!Array.isArray(state.jobs)||!Array.isArray(state.order)||state.jobs.length>this.#maxHistory+this.#maxQueued)throw new Error("QUEUE_STATE_INVALID");
  const jobs=new Map(),idempotencyKeys=new Set();
  for(const job of state.jobs){
   if(!job||typeof job.id!=="string"||!validRepo(job.repository)||typeof job.workflow!=="string"||typeof job.ref!=="string"||!Array.isArray(job.labels)||job.labels.some(x=>typeof x!=="string")||!Number.isInteger(job.attempts)||job.attempts<0||!Number.isInteger(job.timeoutMs)||job.timeoutMs<1000||(!TRANSITIONS[job.state]&&!TERMINAL.has(job.state))||typeof job.updatedAt!=="string")throw new Error("QUEUE_STATE_INVALID");
   if(job.idempotencyKey!==undefined&&job.idempotencyKey!==null&&(typeof job.idempotencyKey!=="string"||!job.idempotencyKey.trim()||job.idempotencyKey.length>256))throw new Error("QUEUE_STATE_IDEMPOTENCY_KEY_INVALID");
   if(job.idempotencyKey){const key=job.repository+"\u0000"+job.idempotencyKey;if(idempotencyKeys.has(key))throw new Error("QUEUE_STATE_DUPLICATE_IDEMPOTENCY_KEY");idempotencyKeys.add(key);}
   if(jobs.has(job.id))throw new Error("QUEUE_STATE_DUPLICATE_ID");
   jobs.set(job.id,job);
  }
  const order=state.order;
  const activeIds=[...jobs.values()].filter(job=>!TERMINAL.has(job.state)).map(job=>job.id);
  if(order.length>this.#maxQueued||new Set(order).size!==order.length||order.some(id=>!jobs.has(id)||TERMINAL.has(jobs.get(id).state))||activeIds.some(id=>!order.includes(id)))throw new Error("QUEUE_STATE_ORDER_INVALID");
  this.#jobs=jobs;this.#order=order;this.#pruneHistory();
 }
 async #acquireLock(){
  const lockPath=this.#filePath+".lock";
  for(let attempt=0;attempt<200;attempt++){
   let handle;
   try{
    handle=await open(lockPath,"wx",0o600);
    await handle.writeFile(JSON.stringify({pid:process.pid,createdAt:Date.now()}));await handle.sync();
    return async()=>{await handle.close();await rm(lockPath,{force:true});};
   }catch(error){
    if(handle){await handle.close().catch(()=>{});await rm(lockPath,{force:true}).catch(()=>{});}
    if(error?.code!=="EEXIST")throw error;
    try{
     const owner=JSON.parse(await readFile(lockPath,"utf8"));
     if(!Number.isInteger(owner.pid))throw new Error("QUEUE_LOCK_INVALID");
     try{process.kill(owner.pid,0);}catch(check){if(check?.code==="ESRCH")await rm(lockPath,{force:true});}
    }catch(readError){if(readError?.code==="ENOENT")continue;if(readError?.message==="QUEUE_LOCK_INVALID"){const info=await stat(lockPath).catch(()=>null);if(info&&Date.now()-info.mtimeMs>30000)await rm(lockPath,{force:true});}}
    await delay(50);
   }
  }
  throw new Error("QUEUE_LOCK_TIMEOUT");
 }
 #serialize(operation){
  const next=this.#tail.then(async()=>{
   const release=await this.#acquireLock();
   try{await this.#reload();return await operation();}
   finally{await release();}
  });
  this.#tail=next.catch(()=>{});
  return next;
 }
 async #persist(){
  const temp=this.#filePath+"."+randomUUID()+".tmp";let handle;
  try{
   handle=await open(temp,"wx",0o600);
   await handle.writeFile(JSON.stringify({schemaVersion:1,jobs:[...this.#jobs.values()],order:this.#order}));
   await handle.sync();await handle.close();handle=null;
   await rename(temp,this.#filePath);await chmod(this.#filePath,0o600);
  }catch(error){if(handle)await handle.close().catch(()=>{});await rm(temp,{force:true}).catch(()=>{});throw error;}
 }
 async enqueue(input){return this.#serialize(async()=>{
  const {repository,workflow,ref,labels=[],timeoutMs=1800000,idempotencyKey}=input??{};
  if(!validRepo(repository))throw new Error("INVALID_REPOSITORY");
  if(typeof workflow!=="string"||!workflow||workflow.length>256)throw new Error("INVALID_WORKFLOW");
  if(typeof ref!=="string"||!ref||ref.length>256)throw new Error("INVALID_REF");
  if(!Array.isArray(labels)||labels.some(x=>typeof x!=="string"||!/^[A-Za-z0-9_.-]{1,64}$/.test(x)))throw new Error("INVALID_LABELS");
  if(!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>21600000)throw new Error("INVALID_JOB_TIMEOUT");
  if(idempotencyKey!==undefined&&(typeof idempotencyKey!=="string"||!idempotencyKey.trim()||idempotencyKey.length>256||/[\r\n\0]/.test(idempotencyKey)))throw new Error("INVALID_IDEMPOTENCY_KEY");
  if(idempotencyKey){const existing=[...this.#jobs.values()].find(job=>job.repository===repository&&job.idempotencyKey===idempotencyKey);if(existing){const sameLabels=[...new Set(labels)].sort().join("\\0")===[...existing.labels].sort().join("\\0");if(existing.workflow!==workflow||existing.ref!==ref||existing.timeoutMs!==timeoutMs||!sameLabels)throw new Error("IDEMPOTENCY_KEY_CONFLICT");return this.#snapshot(existing);}}
  if(this.#order.length>=this.#maxQueued)throw new Error("QUEUE_FULL");
  const now=new Date().toISOString(),job={id:randomUUID(),repository,workflow,ref,labels:[...new Set(labels)],timeoutMs,...(idempotencyKey?{idempotencyKey}:{}),state:"queued",attempts:0,createdAt:now,updatedAt:now};
  this.#jobs.set(job.id,job);this.#order.push(job.id);
  try{await this.#persist();}catch(error){this.#jobs.delete(job.id);this.#order=this.#order.filter(id=>id!==job.id);throw error;}
  return this.#snapshot(job);
 });}
 async claim(repository){return this.#serialize(async()=>{const id=this.#order.find(k=>{const j=this.#jobs.get(k);return j?.state==="queued"&&j.repository===repository;});if(!id)return null;return this.#transition(id,"dispatching");});}
 async transition(id,state,details={}){return this.#serialize(async()=>this.#transition(id,state,details));}
 async #transition(id,state,details={}){
  const job=this.#jobs.get(id);if(!job)throw new Error("JOB_NOT_FOUND");
  if(!TRANSITIONS[job.state]?.has(state))throw new Error("INVALID_JOB_TRANSITION");
  if(!details||typeof details!=="object"||Object.keys(details).some(k=>!DETAIL_KEYS.has(k)))throw new Error("INVALID_JOB_METADATA");
  for(const value of Object.values(details))if(typeof value!=="string"||value.length>2048)throw new Error("INVALID_JOB_METADATA");
  const next={...job,...details,state,updatedAt:new Date().toISOString()},previousOrder=[...this.#order];if(state==="dispatching"&&job.state!=="dispatching")next.attempts++;
  this.#jobs.set(id,next);if(TERMINAL.has(state)){this.#order=this.#order.filter(x=>x!==id);this.#pruneHistory();}
  try{await this.#persist();return this.#snapshot(next);}catch(error){this.#jobs.set(id,job);this.#order=previousOrder;throw error;}
 }
 async get(id){await this.#tail;await this.#reload();const j=this.#jobs.get(id);return j?this.#snapshot(j):null;}
 async list({repository,state}={}){await this.#tail;await this.#reload();return [...this.#jobs.values()].filter(j=>(!repository||j.repository===repository)&&(!state||j.state===state)).map(j=>this.#snapshot(j));}
 #snapshot(job){return Object.freeze({...job,labels:[...job.labels]});}
}
