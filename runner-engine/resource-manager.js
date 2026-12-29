export class ResourceManager {
 #limits;#reserved=new Map();
 constructor({limits={cpu:1,memoryMb:512,pidsLimit:64,concurrency:1}}={}){for(const [k,v] of Object.entries(limits))if(!Number.isFinite(v)||v<=0)throw new Error("RESOURCE_LIMIT_INVALID");this.#limits=Object.freeze({...limits});}
 canFit(request={}){const allowed=new Set([...Object.keys(this.#limits),"pids"]);if(Object.keys(request).some(key=>!allowed.has(key)))return false;const normalized={...request,pidsLimit:request.pidsLimit??request.pids??0};return Object.entries(this.#limits).every(([key,limit])=>{const amount=normalized[key]??(key==="concurrency"?1:0);return Number.isFinite(amount)&&amount>=0&&amount<=limit;});}
 canReserve(jobId,request={}){if(this.#reserved.has(jobId))return true;if(!this.canFit(request))return false;const normalized={...request,pidsLimit:request.pidsLimit??request.pids??0};for(const [key,limit] of Object.entries(this.#limits)){const total=[...this.#reserved.values()].reduce((sum,x)=>sum+x[key],0)+(normalized[key]??(key==="concurrency"?1:0));if(total>limit)return false;}return true;}
 reserve(jobId,request={}){if(this.#reserved.has(jobId))return this.#reserved.get(jobId);if(!this.canReserve(jobId,request))throw new Error("RESOURCE_QUOTA_BLOCKED");const normalized={...request,pidsLimit:request.pidsLimit??request.pids??0};const next={};for(const key of Object.keys(this.#limits))next[key]=normalized[key]??(key==="concurrency"?1:0);this.#reserved.set(jobId,Object.freeze(next));return next;}
 release(jobId){return this.#reserved.delete(jobId);}
 snapshot(){return Object.freeze({limits:this.#limits,reserved:Object.fromEntries(this.#reserved)});}
}
