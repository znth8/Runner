import {assertProviderContract} from "./protocol.js";
export class ProviderManager {
 #providers=new Map();#health=new Map();#costGuard;
 constructor({providers=[],costGuard,audit={write:async()=>{}}}={}) {
  if(!costGuard||typeof costGuard.evaluate!=="function")throw new Error("COST_GUARD_REQUIRED");
  this.#costGuard=costGuard;this.audit=audit;
  for(const provider of providers)this.register(provider);
 }
 register(provider){assertProviderContract(provider);if(this.#providers.has(provider.id))throw new Error("PROVIDER_ALREADY_REGISTERED");this.#providers.set(provider.id,provider);this.#health.set(provider.id,{healthy:false,score:0,checkedAt:null});return provider.id;}
 deregister(id){return this.#providers.delete(id);}
 getProvider(id){return this.#providers.get(id)||null;}
 list(){return [...this.#providers.values()].map(p=>Object.freeze({id:p.id,capabilities:p.capabilities,health:this.#health.get(p.id)}));}
 async checkHealth(id){const p=this.#providers.get(id);if(!p)throw new Error("PROVIDER_NOT_FOUND");try{const h=await p.health_check();const state={healthy:h?.healthy===true,score:h?.healthy===true?100:0,checkedAt:new Date().toISOString(),details:h?.details??null};this.#health.set(id,state);return Object.freeze(state);}catch{const state={healthy:false,score:0,checkedAt:new Date().toISOString(),details:"HEALTH_CHECK_FAILED"};this.#health.set(id,state);return Object.freeze(state);}}
 async route(job,{preferredProviderIds=[],excludeProviderIds=[],resourceCheck}={}) {
  const candidates=[...this.#providers.values()].filter(p=>(!preferredProviderIds.length||preferredProviderIds.includes(p.id))&&!excludeProviderIds.includes(p.id)).map(p=>({provider:p,health:this.#health.get(p.id),cost:this.#costGuard.evaluate(p.id,job)})).filter(x=>x.cost.allowed&&x.health?.healthy&&x.provider.capabilities?.commands?.includes(job.command.name)&&(!job.trustLevel||x.provider.capabilities.trustLevels?.includes(job.trustLevel))&&Object.entries(job.resources||{}).every(([key,value])=>!x.provider.capabilities.resourceLimits||value<=(x.provider.capabilities.resourceLimits[key]??Infinity))&&x.provider.capabilities?.mayDeployProduction!==true&&(!resourceCheck||resourceCheck(x.provider)));
  candidates.sort((a,b)=>(b.health.score-a.health.score)||((b.provider.capabilities.priority||0)-(a.provider.capabilities.priority||0)));
  if(!candidates.length){await this.audit.write({type:"provider.route_blocked",jobId:job.id,reason:"NO_VERIFIED_ZERO_COST_PROVIDER"});return null;}
  return candidates[0].provider;
 }
 async usage(id){const p=this.#providers.get(id);if(!p)throw new Error("PROVIDER_NOT_FOUND");return p.get_usage();}
 async refreshUsage(id,quotaManager){const p=this.#providers.get(id);if(!p)throw new Error("PROVIDER_NOT_FOUND");try{const usage=await p.get_usage();if(!usage||usage.known===false||!Number.isSafeInteger(usage.used)||usage.used<0)return Object.freeze({known:false,state:"QUOTA_UNKNOWN"});return quotaManager.report(id,{used:usage.used,remaining:usage.remaining??null,resetAt:usage.resetAt??null});}catch{return Object.freeze({known:false,state:"QUOTA_UNKNOWN"});}}
}
