import {createHmac,timingSafeEqual} from "node:crypto";
import {createServer} from "node:http";

const MAX_BODY_BYTES=512*1024;
const REPOSITORY_RE=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const WORKFLOW_RE=/^[A-Za-z0-9_.-]+\.ya?ml$/;
const SHA_RE=/^[a-f0-9]{40}$/i;
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(status,code){const error=new Error(code);error.status=status;error.code=code;throw error;}
function send(response,status,payload){
 const body=JSON.stringify(payload);
 response.writeHead(status,{"content-type":"application/json; charset=utf-8","content-length":Buffer.byteLength(body),"cache-control":"no-store","x-content-type-options":"nosniff"});
 response.end(body);
}
async function readBody(request){
 const chunks=[];let size=0;
 for await(const chunk of request){
  size+=chunk.length;
  if(size>MAX_BODY_BYTES)fail(413,"WEBHOOK_BODY_TOO_LARGE");
  chunks.push(chunk);
 }
 return Buffer.concat(chunks);
}
function verifySignature(rawBody,header,secret){
 if(typeof header!=="string"||!/^sha256=[a-f0-9]{64}$/i.test(header))return false;
 const supplied=Buffer.from(header.slice(7),"hex");
 const expected=createHmac("sha256",secret).update(rawBody).digest();
 return supplied.length===expected.length&&timingSafeEqual(supplied,expected);
}
function validatePolicy(policy,profiles){
 if(!policy||typeof policy!=="object"||Array.isArray(policy)||policy.schemaVersion!==1||
    !Array.isArray(policy.repositories)||policy.repositories.length===0||policy.repositories.length>100)throw new Error("WEBHOOK_POLICY_INVALID");
 const map=new Map();
 for(const item of policy.repositories){
  if(!item||typeof item!=="object"||!REPOSITORY_RE.test(item.repository??"")||
     typeof item.repositoryId!=="string"||!/^\d+$/.test(item.repositoryId)||
     typeof item.organization!=="string"||!/^[A-Za-z0-9-]{1,39}$/.test(item.organization)||
     typeof item.organizationId!=="string"||!/^\d+$/.test(item.organizationId)||
     !Array.isArray(item.allowedRoles)||item.allowedRoles.length===0||
     item.allowedRoles.some(role=>!["admin","member"].includes(role))||
     !Array.isArray(item.pushRefs)||item.pushRefs.length===0||
     item.pushRefs.some(ref=>typeof ref!=="string"||!/^refs\/heads\/[A-Za-z0-9._/-]{1,200}$/.test(ref)||ref.includes(".."))||
     typeof item.pushWorkflow!=="string"||!WORKFLOW_RE.test(item.pushWorkflow)||
     !Number.isInteger(item.jobTimeoutMinutes)||item.jobTimeoutMinutes<1||item.jobTimeoutMinutes>360||
     map.has(item.repository))throw new Error("WEBHOOK_POLICY_ENTRY_INVALID");
  const profile=profiles.get(item.repository);
  if(!profile||!profile.allowedWorkflows.includes(item.pushWorkflow)||profile.repository.split("/")[0].toLowerCase()!==item.organization.toLowerCase())throw new Error("WEBHOOK_POLICY_REPOSITORY_MISMATCH");
  map.set(item.repository,Object.freeze({...item,allowedRoles:[...new Set(item.allowedRoles)],pushRefs:[...new Set(item.pushRefs)]}));
 }
 return map;
}

export function createGitHubPushWebhookServer({
 profiles,policy,installationIdProvider,membershipVerifier,jobs,audit,webhookSecret,
 host="127.0.0.1",port=8787
}={}){
 if(!Array.isArray(profiles)||profiles.length===0||typeof installationIdProvider!=="function"||
    typeof membershipVerifier!=="function"||!jobs||typeof jobs.enqueue!=="function"||
    !audit||typeof audit.write!=="function")throw new Error("GITHUB_WEBHOOK_DEPENDENCIES_REQUIRED");
 if(typeof webhookSecret!=="string"||Buffer.byteLength(webhookSecret)<32)throw new Error("GITHUB_WEBHOOK_SECRET_INVALID");
 if(host!=="127.0.0.1"&&host!=="::1")throw new Error("GITHUB_WEBHOOK_BIND_MUST_BE_LOOPBACK");
 if(!Number.isInteger(port)||port<0||port>65535)throw new Error("GITHUB_WEBHOOK_PORT_INVALID");
 const profileMap=new Map(profiles.map(profile=>[profile.repository,profile]));
 const policyMap=validatePolicy(policy,profileMap);
 let started=false;
 const server=createServer(async(request,response)=>{
  try{
   const url=new URL(request.url||"/","http://127.0.0.1");
   if(request.method==="GET"&&url.pathname==="/healthz"){send(response,200,{ok:true});return;}
   if(request.method!=="POST"||url.pathname!=="/github/webhook"){send(response,404,{error:"NOT_FOUND"});return;}
   const raw=await readBody(request);
   if(!verifySignature(raw,request.headers["x-hub-signature-256"],webhookSecret)){send(response,401,{error:"WEBHOOK_SIGNATURE_INVALID"});return;}
   const event=request.headers["x-github-event"];
   if(event!=="push"){send(response,202,{accepted:true,ignored:true,reason:"EVENT_NOT_CONFIGURED"});return;}
   const delivery=request.headers["x-github-delivery"];
   if(typeof delivery!=="string"||!UUID_RE.test(delivery)){send(response,400,{error:"WEBHOOK_DELIVERY_ID_INVALID"});return;}
   let payload;
   try{payload=JSON.parse(raw.toString("utf8"));}catch{send(response,400,{error:"WEBHOOK_JSON_INVALID"});return;}
   if(!payload||typeof payload!=="object"||Array.isArray(payload)){send(response,400,{error:"WEBHOOK_PAYLOAD_INVALID"});return;}
   const repo=payload.repository;
   const repository=repo?.full_name;
   if(typeof repository!=="string"||!REPOSITORY_RE.test(repository)){send(response,400,{error:"WEBHOOK_REPOSITORY_INVALID"});return;}
   const rule=policyMap.get(repository),profile=profileMap.get(repository);
   if(!rule||!profile||repo.private!==true||String(repo.id)!==rule.repositoryId||
      String(repo.owner?.id)!==rule.organizationId||
      String(payload.installation?.id)!==String(await installationIdProvider({repository}))||
      String(repo.owner?.login??"").toLowerCase()!==rule.organization.toLowerCase()||
      repo.owner?.type!=="Organization"){
    send(response,403,{error:"WEBHOOK_REPOSITORY_NOT_AUTHORIZED"});return;
   }
   if(payload.deleted===true){send(response,202,{accepted:true,ignored:true,reason:"BRANCH_DELETED"});return;}
   const ref=payload.ref;
   if(typeof ref!=="string"||!rule.pushRefs.includes(ref)){send(response,202,{accepted:true,ignored:true,reason:"REF_NOT_CONFIGURED"});return;}
   const commit=payload.after;
   if(typeof commit!=="string"||!SHA_RE.test(commit)){send(response,400,{error:"WEBHOOK_COMMIT_INVALID"});return;}
   const sender=payload.sender;
   if(typeof sender?.login!=="string"||! /^[A-Za-z0-9-]{1,39}$/.test(sender.login)||!/^\d+$/.test(String(sender.id??""))){
    send(response,403,{error:"WEBHOOK_ACTOR_INVALID"});return;
   }
   const membership=await membershipVerifier({
    repository,organization:rule.organization,actor:sender.login,actorId:String(sender.id),allowedRoles:rule.allowedRoles
   });
   if(!membership?.allowed){send(response,403,{error:"ORGANIZATION_MEMBERSHIP_REQUIRED"});return;}
   const branch=ref.slice("refs/heads/".length);
   if(!branch||branch.includes("..")){send(response,400,{error:"WEBHOOK_BRANCH_INVALID"});return;}
   const timeoutMs=rule.jobTimeoutMinutes*60_000;
   const idempotencyKey="github-push:"+commit.toLowerCase()+":"+branch+":"+rule.pushWorkflow;
   const job=await jobs.enqueue({
    repository,workflow:rule.pushWorkflow,ref:branch,labels:profile.labels,
    timeoutMs,idempotencyKey
   });
   await audit.write({
    type:"runner.webhook.push_accepted",at:new Date().toISOString(),
    deliveryId:delivery,repository,actorId:String(sender.id),actorRole:membership.role||null,
    ref,commit:commit.toLowerCase(),workflow:rule.pushWorkflow,jobId:job.id
   });
   send(response,202,{accepted:true,jobId:job.id,repository,workflow:job.workflow,ref:job.ref,state:job.state});
  }catch(error){
   const status=Number.isInteger(error?.status)?error.status:
    error?.message==="QUEUE_FULL"?503:
    String(error?.message||"").startsWith("GITHUB_ORG_MEMBERSHIP_API_")?503:500;
   if(status>=500){
    try{await audit.write({type:"runner.webhook.request_failed",at:new Date().toISOString(),errorCode:String(error?.code||"WEBHOOK_REQUEST_FAILED").slice(0,120)});}catch{}
   }
   send(response,status,{error:status===500?"WEBHOOK_REQUEST_FAILED":String(error?.code||error?.message||"WEBHOOK_REQUEST_REJECTED").slice(0,120)});
  }
 });
 return Object.freeze({
  async listen(){
   if(started)throw new Error("GITHUB_WEBHOOK_ALREADY_LISTENING");
   await new Promise((resolve,reject)=>{
    const onError=error=>{server.off("listening",onListening);reject(error);};
    const onListening=()=>{server.off("error",onError);resolve();};
    server.once("error",onError);server.once("listening",onListening);server.listen(port,host);
   });
   started=true;
   const address=server.address();
   return Object.freeze({listening:true,host,port:typeof address==="object"&&address?address.port:port});
  },
  async close(){
   if(!started)return false;
   await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
   started=false;return true;
  }
 });
}
