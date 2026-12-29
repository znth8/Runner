export function createLocalRunnerProvider({transport,enabled=false,freeTierVerified=false,estimatedCostMinor=null,capabilities={}}={}) {
 if(typeof transport!=="function")throw new Error("LOCAL_RUNNER_TRANSPORT_REQUIRED");
 const allowed=enabled&&freeTierVerified&&estimatedCostMinor===0;
 const call=(operation,payload)=>{if(!allowed)throw new Error("PROVIDER_DISABLED_COST_UNVERIFIED");return transport({operation,payload});};
 return Object.freeze({id:"local-runner",capabilities:Object.freeze({...capabilities,trustLevels:["trusted"],priority:1}),async submit_job(job){return call("submit_job",job);},async get_job_status(ref){return call("get_job_status",ref);},async cancel_job(ref){return call("cancel_job",ref);},async collect_artifacts(ref){return call("collect_artifacts",ref);},async get_usage(){return call("get_usage",{});},async health_check(){try{return await call("health_check",{});}catch{return {healthy:false};}}});
}
