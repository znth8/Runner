import { randomUUID } from "node:crypto";
const TERMINAL = new Set(["succeeded","failed","cancelled","timed_out"]);
const TRANSITIONS = Object.freeze({queued:new Set(["dispatching","cancelled","timed_out"]),dispatching:new Set(["dispatching","running","queued","failed","cancelled","timed_out"]),running:new Set(["succeeded","failed","cancelled","timed_out"])});
export class JobQueue {
  #jobs = new Map(); #order = []; #maxQueued; #maxHistory;
  constructor({maxQueued=500,maxHistory=2000}={}) { if(!Number.isInteger(maxQueued)||maxQueued<1||maxQueued>10000||!Number.isInteger(maxHistory)||maxHistory<100||maxHistory>10000) throw new Error("INVALID_QUEUE_LIMIT"); this.#maxQueued=maxQueued;this.#maxHistory=maxHistory; }
  enqueue(input) {
    if(this.#order.length>=this.#maxQueued) throw new Error("QUEUE_FULL");
    const {repository,workflow,ref,labels=[],timeoutMs=1800000}=input??{};
    if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository??"")) throw new Error("INVALID_REPOSITORY");
    if(typeof workflow!=="string"||!workflow||workflow.length>256) throw new Error("INVALID_WORKFLOW");
    if(typeof ref!=="string"||!ref||ref.length>256) throw new Error("INVALID_REF");
    if(!Array.isArray(labels)||labels.some(x=>typeof x!=="string"||!/^[a-zA-Z0-9_.-]{1,64}$/.test(x))) throw new Error("INVALID_LABELS");
    if(!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>21600000) throw new Error("INVALID_JOB_TIMEOUT");
    const now=new Date().toISOString(), job={id:randomUUID(),repository,workflow,ref,labels:[...new Set(labels)],timeoutMs,state:"queued",attempts:0,createdAt:now,updatedAt:now};
    this.#jobs.set(job.id,job); this.#order.push(job.id); return this.get(job.id);
  }
  claim(repository) { const id=this.#order.find(k=>{const j=this.#jobs.get(k);return j?.state==="queued"&&j.repository===repository;}); return id?this.transition(id,"dispatching"):null; }
  transition(id,state,details={}) {
    const job=this.#jobs.get(id); if(!job) throw new Error("JOB_NOT_FOUND");
    if(!TRANSITIONS[job.state]?.has(state)) throw new Error("INVALID_JOB_TRANSITION");
    const next={...job,...details,state,updatedAt:new Date().toISOString()}; if(state==="dispatching"&&job.state!=="dispatching") next.attempts++;
    this.#jobs.set(id,next); if(TERMINAL.has(state)){this.#order=this.#order.filter(x=>x!==id);const history=[...this.#jobs.values()].filter(j=>TERMINAL.has(j.state)).sort((a,b)=>Date.parse(a.updatedAt)-Date.parse(b.updatedAt));while(history.length>this.#maxHistory)this.#jobs.delete(history.shift().id);} return this.get(id);
  }
  get(id) { const j=this.#jobs.get(id); return j?Object.freeze({...j,labels:[...j.labels]}):null; }
  list({repository,state}={}) { return [...this.#jobs.values()].filter(j=>(!repository||j.repository===repository)&&(!state||j.state===state)).map(j=>this.get(j.id)); }
}