export class CostGuard {
 #budget;#usage=new Map();#providers;
 constructor({budgetMinor=0,currency="IDR",providers=[]}={}) {
  if(!Number.isSafeInteger(budgetMinor)||budgetMinor!==0)throw new Error("KIT_BUDGET_MUST_BE_ZERO");
  this.#budget=budgetMinor;this.currency=currency;this.#providers=new Map(providers.map(p=>[p.id,p]));
 }
 evaluate(providerId,job={}) {
  const p=this.#providers.get(providerId);
  if(!p||p.enabled!==true||p.freeTierVerified!==true||p.estimatedCostMinor!==0)return Object.freeze({allowed:false,state:"QUOTA_BLOCKED",reason:"PROVIDER_COST_NOT_VERIFIED_ZERO"});
  const usage=this.#usage.get(providerId)||{jobs:0,quotaRemaining:null};
  if(usage.quotaRemaining===0)return Object.freeze({allowed:false,state:"QUOTA_BLOCKED",reason:"PROVIDER_QUOTA_EXHAUSTED"});
  if(p.maxConcurrent&&usage.jobs>=p.maxConcurrent)return Object.freeze({allowed:false,state:"QUOTA_BLOCKED",reason:"PROVIDER_CONCURRENCY_LIMIT"});
  if(job.trustLevel==="untrusted"&&p.acceptsUntrusted!==true)return Object.freeze({allowed:false,state:"QUOTA_BLOCKED",reason:"PROVIDER_TRUST_POLICY"});
  return Object.freeze({allowed:true,state:"ELIGIBLE",reason:"VERIFIED_ZERO_COST"});
 }
 reserve(providerId,job={}){const decision=this.evaluate(providerId,job);if(!decision.allowed)throw new Error(decision.reason);const old=this.#usage.get(providerId)||{jobs:0,quotaRemaining:null};this.#usage.set(providerId,{...old,jobs:old.jobs+1});return Object.freeze({providerId,reserved:true});}
 release(providerId){const old=this.#usage.get(providerId);if(!old)return false;this.#usage.set(providerId,{...old,jobs:Math.max(0,old.jobs-1)});return true;}
 report(providerId,{jobsDelta=0,quotaRemaining}={}) {
  if(!Number.isSafeInteger(jobsDelta))throw new Error("USAGE_DELTA_INVALID");
  const old=this.#usage.get(providerId)||{jobs:0,quotaRemaining:null};
  const next={jobs:Math.max(0,old.jobs+jobsDelta),quotaRemaining:quotaRemaining===undefined?old.quotaRemaining:quotaRemaining};
  if(next.quotaRemaining!==null&&(!Number.isSafeInteger(next.quotaRemaining)||next.quotaRemaining<0))throw new Error("QUOTA_VALUE_INVALID");
  this.#usage.set(providerId,next);return Object.freeze({...next});
 }
 snapshot(){return Object.freeze({budgetMinor:this.#budget,currency:this.currency,providers:Object.fromEntries(this.#usage)});}
}
