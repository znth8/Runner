export class RecoveryEngine {
 #maxAttempts;#baseDelay;#maxDelay;#records=new Map();
 constructor({maxAttempts=3,baseDelayMs=1000,maxDelayMs=60000}={}){if(!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>5||!Number.isSafeInteger(baseDelayMs)||baseDelayMs<100||!Number.isSafeInteger(maxDelayMs)||maxDelayMs<baseDelayMs)throw new Error("RECOVERY_POLICY_INVALID");this.#maxAttempts=maxAttempts;this.#baseDelay=baseDelayMs;this.#maxDelay=maxDelayMs;}
 schedule(jobId,{classification,attempt=0,now=Date.now()}={}){if(!["TRANSIENT","TIMEOUT"].includes(classification)||attempt>=this.#maxAttempts)return Object.freeze({retry:false,state:"FAILED"});const delay=Math.min(this.#maxDelay,this.#baseDelay*2**attempt);const record=Object.freeze({jobId,attempt:attempt+1,notBefore:now+delay,delayMs:delay,state:"RECOVERY_PENDING"});this.#records.set(jobId,record);return Object.freeze({retry:true,...record});}
 due(now=Date.now()){return [...this.#records.values()].filter(x=>x.notBefore<=now);}
 complete(jobId){return this.#records.delete(jobId);}
}
