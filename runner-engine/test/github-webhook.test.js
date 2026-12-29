import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {createGitHubPushWebhookServer} from "../github-webhook.js";

const secret="runner-webhook-test-secret-with-32-plus-characters";
const profile={repository:"Acme/private-app",labels:["kit-private"],allowedWorkflows:["build.yml"]};
const policy={schemaVersion:1,repositories:[{
 repository:"Acme/private-app",repositoryId:"12345",organization:"Acme",organizationId:"77",
 allowedRoles:["admin","member"],pushWorkflow:"build.yml",pushRefs:["refs/heads/main"],jobTimeoutMinutes:30
}]};
const payload=(overrides={})=>({
 ref:"refs/heads/main",after:"a".repeat(40),deleted:false,
 repository:{id:12345,full_name:"Acme/private-app",private:true,owner:{login:"Acme",id:77,type:"Organization"}},
 installation:{id:987},
 sender:{login:"alice",id:555},
 ...overrides
});

function harness({membership={allowed:true,role:"member"},installationId="987"}={}){
 const queued=[],events=[],membershipCalls=[];
 const jobs={
  enqueue:async input=>{
   const existing=queued.find(job=>job.idempotencyKey===input.idempotencyKey);
   if(existing){
    if(existing.workflow!==input.workflow||existing.ref!==input.ref||existing.timeoutMs!==input.timeoutMs)throw new Error("IDEMPOTENCY_KEY_CONFLICT");
    return existing;
   }
   const job={id:"job-"+(queued.length+1),state:"queued",...input};
   queued.push(job);return job;
  }
 };
 const server=createGitHubPushWebhookServer({
  profiles:[profile],policy,installationIdProvider:async()=>installationId,
  membershipVerifier:async args=>(membershipCalls.push(args),membership),
  jobs,audit:{write:async event=>events.push(event)},webhookSecret:secret,port:0
 });
 return {server,queued,events,membershipCalls};
}
function signature(body){return "sha256="+createHmac("sha256",secret).update(body).digest("hex");}
async function post(server,body,{event="push",delivery="123e4567-e89b-42d3-a456-426614174000",sig=signature(body)}={}){
 const listening=await server.address;
 return listening;
}
async function send(h,body,options={}){
 const address=h.address;
 const raw=JSON.stringify(body);
 const response=await fetch("http://127.0.0.1:"+address.port+"/github/webhook",{
  method:"POST",
  headers:{
   "content-type":"application/json",
   "x-github-event":options.event??"push",
   "x-github-delivery":options.delivery??"123e4567-e89b-42d3-a456-426614174000",
   "x-hub-signature-256":options.sig??signature(raw)
  },
  body:raw
 });
 return {response,data:await response.json()};
}

async function running(h){
 h.address=await h.server.listen();
 return h;
}

test("verified private-repo push from an active organization member creates a local Runner job",async()=>{
 const h=await running(harness());
 try{
  const {response,data}=await send(h,payload());
  assert.equal(response.status,202);
  assert.equal(data.accepted,true);
  assert.equal(data.jobId,"job-1");
  assert.equal(h.queued.length,1);
  assert.equal(h.queued[0].repository,"Acme/private-app");
  assert.equal(h.queued[0].workflow,"build.yml");
  assert.equal(h.queued[0].ref,"main");
  assert.equal(h.queued[0].timeoutMs,1800000);
  assert.equal(h.queued[0].idempotencyKey,"github-push:"+"a".repeat(40)+":main:build.yml");
  assert.equal(h.membershipCalls[0].organization,"Acme");
  assert.equal(h.membershipCalls[0].actorId,"555");
  assert.ok(h.events.some(event=>event.type==="runner.webhook.push_accepted"));
 }finally{await h.server.close();}
});

test("re-delivered push for the same commit remains idempotent",async()=>{
 const h=await running(harness());
 try{
  const first=await send(h,payload());
  const second=await send(h,payload(),{delivery:"223e4567-e89b-42d3-a456-426614174000"});
  assert.equal(first.data.jobId,second.data.jobId);
  assert.equal(h.queued.length,1);
 }finally{await h.server.close();}
});

test("rejects an invalid HMAC signature before membership lookup or queue insertion",async()=>{
 const h=await running(harness());
 try{
  const raw=JSON.stringify(payload());
  const {response,data}=await send(h,payload(),{sig:"sha256="+"0".repeat(64)});
  assert.equal(response.status,401);
  assert.equal(data.error,"WEBHOOK_SIGNATURE_INVALID");
  assert.equal(h.membershipCalls.length,0);
  assert.equal(h.queued.length,0);
 }finally{await h.server.close();}
});

test("rejects senders who are not active organization members",async()=>{
 const h=await running(harness({membership:{allowed:false,reason:"NOT_ORGANIZATION_MEMBER"}}));
 try{
  const {response,data}=await send(h,payload());
  assert.equal(response.status,403);
  assert.equal(data.error,"ORGANIZATION_MEMBERSHIP_REQUIRED");
  assert.equal(h.queued.length,0);
 }finally{await h.server.close();}
});

test("rejects public repositories, owner mismatches, and unexpected App installations",async()=>{
 const cases=[
  payload({repository:{...payload().repository,private:false}}),
  payload({repository:{...payload().repository,owner:{login:"Elsewhere",id:88,type:"Organization"}}}),
  payload({installation:{id:999}})
 ];
 for(let i=0;i<cases.length;i++){
  const h=await running(harness());
  try{
   if(i===2)h.installationIdProvider=async()=>"987";
   const raw=JSON.stringify(cases[i]);
   const res=await fetch("http://127.0.0.1:"+h.address.port+"/github/webhook",{method:"POST",headers:{"content-type":"application/json","x-github-event":"push","x-github-delivery":"123e4567-e89b-42d3-a456-426614174000","x-hub-signature-256":signature(raw)},body:raw});
   assert.equal(res.status,403);
   assert.equal(h.queued.length,0);
  }finally{await h.server.close();}
 }
});

test("ignores unapproved branches and non-push events",async()=>{
 const h=await running(harness());
 try{
  const branch=await send(h,payload({ref:"refs/heads/feature/test"}));
  assert.equal(branch.response.status,202);
  assert.equal(branch.data.ignored,true);
  const other=await send(h,payload(),{event:"issues"});
  assert.equal(other.response.status,202);
  assert.equal(other.data.ignored,true);
  assert.equal(h.queued.length,0);
  assert.equal(h.membershipCalls.length,0);
 }finally{await h.server.close();}
});

test("health endpoint reports only service liveness",async()=>{
 const h=await running(harness());
 try{
  const response=await fetch("http://127.0.0.1:"+h.address.port+"/healthz");
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ok:true});
 }finally{await h.server.close();}
});

test("refuses to bind the webhook listener to a public interface",()=>{
 assert.throws(()=>createGitHubPushWebhookServer({
  profiles:[profile],policy,installationIdProvider:async()=>"987",membershipVerifier:async()=>({allowed:true}),
  jobs:{enqueue:async x=>x},audit:{write:async()=>{}},webhookSecret:secret,host:"0.0.0.0"
 }),/GITHUB_WEBHOOK_BIND_MUST_BE_LOOPBACK/);
});
