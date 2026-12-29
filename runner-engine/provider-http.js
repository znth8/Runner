export function createHttpProviderAdapter({id,capabilities,transport,credentialProvider,enabled=false,freeTierVerified=false,estimatedCostMinor=null,timeoutMs=15000}={}) {
 if(typeof id!=="string"||!id||typeof transport!=="function"||typeof credentialProvider!=="function")throw new Error("HTTP_PROVIDER_DEPENDENCIES_REQUIRED");
 const assertEnabled=()=>{if(!enabled||!freeTierVerified||estimatedCostMinor!==0)throw new Error("PROVIDER_DISABLED_COST_UNVERIFIED");};
 const call=async(operation,payload)=>{assertEnabled();const credential=await credentialProvider({providerId:id,operation});if(typeof credential!=="string"||!credential)throw new Error("PROVIDER_CREDENTIAL_UNAVAILABLE");return transport({operation,payload,credential,timeoutMs});};
 return Object.freeze({id,capabilities,async submit_job(job){return call("submit_job",job);},async get_job_status(ref){return call("get_job_status",ref);},async cancel_job(ref){return call("cancel_job",ref);},async collect_artifacts(ref){return call("collect_artifacts",ref);},async get_usage(){return call("get_usage",{});},async health_check(){try{return await call("health_check",{});}catch{return {healthy:false};}}});
}
