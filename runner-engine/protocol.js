import { createHash } from "node:crypto";

export const KURP_VERSION = "1.0.0";
export const JOB_STATES = Object.freeze(["queued","scheduled","submitted","running","succeeded","failed","cancelled","timed_out","quota_blocked","recovery_pending"]);
const TRANSITIONS = Object.freeze({
 queued:new Set(["scheduled","cancelled","quota_blocked"]),
 scheduled:new Set(["submitted","queued","cancelled","quota_blocked"]),
 submitted:new Set(["running","succeeded","failed","cancelled","timed_out","recovery_pending"]),
 running:new Set(["succeeded","failed","cancelled","timed_out","recovery_pending"]),
 recovery_pending:new Set(["queued","failed","cancelled","quota_blocked"])
});
const ID=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
export function normalizeJob(input) {
 if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("KURP_JOB_INVALID");
 const {id,repository,command,inputs={},resources={},timeoutMs=600000,trustLevel="trusted",costPolicy="zero"}=input;
 if(typeof id!=="string"||!ID.test(id))throw new Error("KURP_JOB_ID_INVALID");
 if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository??""))throw new Error("KURP_REPOSITORY_INVALID");
 if(!command||typeof command!=="object"||Array.isArray(command)||typeof command.name!=="string"||!ID.test(command.name))throw new Error("KURP_COMMAND_INVALID");
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>21600000)throw new Error("KURP_TIMEOUT_INVALID");
 if(!["trusted","untrusted"].includes(trustLevel))throw new Error("KURP_TRUST_LEVEL_INVALID");
 if(costPolicy!=="zero")throw new Error("KURP_COST_POLICY_UNSUPPORTED");
 if(!inputs||typeof inputs!=="object"||Array.isArray(inputs)||Object.getPrototypeOf(inputs)!==Object.prototype||!resources||typeof resources!=="object"||Array.isArray(resources)||Object.getPrototypeOf(resources)!==Object.prototype)throw new Error("KURP_INPUTS_INVALID");
 const idempotencyKey=input.idempotencyKey??createHash("sha256").update(JSON.stringify([repository,command,inputs])).digest("hex");if(typeof idempotencyKey!=="string"||idempotencyKey.length<16||idempotencyKey.length>256)throw new Error("KURP_IDEMPOTENCY_KEY_INVALID");
 if(Buffer.byteLength(JSON.stringify({command,inputs,resources}))>1024*1024)throw new Error("KURP_JOB_PAYLOAD_TOO_LARGE");
 return Object.freeze({protocol:KURP_VERSION,id,repository,command:Object.freeze({...command}),inputs:Object.freeze({...inputs}),resources:Object.freeze({...resources}),timeoutMs,trustLevel,costPolicy,createdAt:input.createdAt||new Date().toISOString(),idempotencyKey});
}
export function transitionJob(job,nextState,details={}) {
 if(!JOB_STATES.includes(nextState)||!TRANSITIONS[job.state]?.has(nextState))throw new Error("KURP_INVALID_STATE_TRANSITION");
 return Object.freeze({...job,...details,state:nextState,updatedAt:new Date().toISOString()});
}
export function classifyProviderError(error) {
 const code=String(error?.code||error?.message||"PROVIDER_UNKNOWN").toUpperCase();
 if(/QUOTA|RATE_LIMIT|BUDGET/.test(code))return "QUOTA_BLOCKED";
 if(/ETIMEDOUT|TIMEOUT|DEADLINE/.test(code))return "TIMEOUT";
 if(/AUTH|TOKEN|PERMISSION|FORBIDDEN|401|403/.test(code))return "AUTH";
 if(/NOT_FOUND|404/.test(code))return "NOT_FOUND";
 if(/NETWORK|ECONN|DNS|UNAVAILABLE|503/.test(code))return "TRANSIENT";
 if(/CANCEL/.test(code))return "CANCELLED";
 return "PERMANENT";
}
export function assertProviderContract(provider) {
 const methods=["submit_job","get_job_status","cancel_job","collect_artifacts","get_usage","health_check"];
 if(!provider||typeof provider!=="object")throw new Error("KURP_PROVIDER_INVALID");
 for(const method of methods)if(typeof provider[method]!=="function")throw new Error("KURP_METHOD_MISSING_"+method.toUpperCase());
 if(typeof provider.id!=="string"||!provider.id)throw new Error("KURP_PROVIDER_ID_INVALID");
 if(!provider.capabilities||typeof provider.capabilities!=="object")throw new Error("KURP_CAPABILITIES_REQUIRED");
 return provider;
}
