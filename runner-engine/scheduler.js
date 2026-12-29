import {normalizeJob} from "./protocol.js";
const TERMINAL=new Set(["completed","succeeded","failed","cancelled","timed_out","quota_blocked"]);
export class PriorityScheduler {
 #queue=[];#dedupe=new Map();#max;#maxHistory;
 constructor({maxQueued=500,maxHistory=2000}={}){if(!Number.isInteger(maxQueued)||maxQueued<1||!Number.isInteger(maxHistory)||maxHistory<100)throw new Error("SCHEDULER_LIMIT_INVALID");this.#max=maxQueued;this.#maxHistory=maxHistory;}
 enqueue(input,{priority=0,notBefore=Date.now()}={}){const job=normalizeJob(input),existing=this.#dedupe.get(job.idempotencyKey);if(existing)return Object.freeze({job:existing.job,deduplicated:true});if(this.#queue.filter(x=>!TERMINAL.has(x.state)).length>=this.#max)throw new Error("QUEUE_FULL");if(!Number.isSafeInteger(priority)||priority< -100||priority>100||!Number.isFinite(notBefore))throw new Error("SCHEDULER_METADATA_INVALID");const item={job,state:"queued",priority,notBefore,sequence:this.#queue.length};this.#queue.push(item);this.#dedupe.set(job.idempotencyKey,item);return Object.freeze({job,deduplicated:false});}
 claim(now=Date.now()){const eligible=this.#queue.filter(x=>x.state==="queued"&&x.notBefore<=now).sort((a,b)=>b.priority-a.priority||Date.parse(a.job.createdAt)-Date.parse(b.job.createdAt));const item=eligible[0];if(!item)return null;item.state="claimed";item.attempts=(item.attempts||0)+1;return Object.freeze({...item});}
 complete(idempotencyKey,{state="completed"}={}){if(!TERMINAL.has(state))throw new Error("SCHEDULER_TERMINAL_STATE_INVALID");const item=this.#dedupe.get(idempotencyKey);if(!item)return false;item.state=state;const terminal=this.#queue.filter(x=>TERMINAL.has(x.state));while(terminal.length>this.#maxHistory){const old=terminal.shift();this.#dedupe.delete(old.job.idempotencyKey);this.#queue=this.#queue.filter(x=>x!==old);}return true;}
 release(idempotencyKey,{delayMs=0}={}){const item=this.#dedupe.get(idempotencyKey);if(!item)return false;item.state="queued";item.notBefore=Date.now()+Math.max(0,Math.min(delayMs,3600000));return true;}
 snapshot(){return this.#queue.map(x=>Object.freeze({...x}));}
}
