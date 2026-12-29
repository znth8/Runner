import {createHash} from "node:crypto";
export class JobDeduplicator {
 #records=new Map();
 key(job){return createHash("sha256").update(JSON.stringify({repository:job.repository,command:job.command,inputs:job.inputs,resources:job.resources,trustLevel:job.trustLevel})).digest("hex");}
 claim(job){const key=this.key(job),existing=this.#records.get(key);if(existing)return Object.freeze({key,duplicate:true,record:existing});const record=Object.freeze({jobId:job.id,state:"claimed",createdAt:new Date().toISOString()});this.#records.set(key,record);return Object.freeze({key,duplicate:false,record});}
 complete(key,{artifactDigest}={}){const old=this.#records.get(key);if(!old)throw new Error("DEDUPLICATION_KEY_NOT_FOUND");const next=Object.freeze({...old,state:"completed",artifactDigest:artifactDigest||null,completedAt:new Date().toISOString()});this.#records.set(key,next);return next;}
 release(key){return this.#records.delete(key);}
}
