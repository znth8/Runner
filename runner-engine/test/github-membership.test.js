import test from "node:test";
import assert from "node:assert/strict";
import {createGitHubOrgMembershipVerifier} from "../github.js";

function setup({status=200,payload={state:"active",role:"member",user:{id:194587145}}}={}){
 const tokenCalls=[],requests=[];
 const verify=createGitHubOrgMembershipVerifier({
  installationTokenProvider:async args=>(tokenCalls.push(args),"x".repeat(32)),
  fetchImpl:async(url,options)=>(requests.push({url:String(url),options}),new Response(status===404?"{}":JSON.stringify(payload),{status,headers:{"content-type":"application/json"}}))
 });
 return {verify,tokenCalls,requests};
}

test("allows an active organization member when the immutable actor ID matches",async()=>{
 const h=setup();
 const result=await h.verify({repository:"Acme/private-app",organization:"Acme",actor:"alice",actorId:"194587145"});
 assert.equal(result.allowed,true);
 assert.equal(result.role,"member");
 assert.deepEqual(h.tokenCalls,[{repository:"Acme/private-app",permissions:{members:"read"}}]);
 assert.equal(h.requests[0].url,"https://api.github.com/orgs/Acme/memberships/alice");
 assert.match(h.requests[0].options.headers.authorization,/^Bearer /);
});

test("allows active organization admins",async()=>{
 const h=setup({payload:{state:"active",role:"admin",user:{id:194587145}}});
 const result=await h.verify({repository:"Acme/private-app",organization:"Acme",actor:"alice",actorId:"194587145"});
 assert.equal(result.allowed,true);
});

test("denies pending, outside, wrong-ID, and disallowed roles",async()=>{
 const pending=setup({payload:{state:"pending",role:"member",user:{id:194587145}}});
 assert.equal((await pending.verify({repository:"Acme/private-app",organization:"Acme",actor:"alice",actorId:"194587145"})).allowed,false);
 const outside=setup({status:404});
 assert.equal((await outside.verify({repository:"Acme/private-app",organization:"Acme",actor:"alice",actorId:"194587145"})).allowed,false);
 const mismatch=setup({payload:{state:"active",role:"member",user:{id:9}}});
 assert.equal((await mismatch.verify({repository:"Acme/private-app",organization:"Acme",actor:"alice",actorId:"194587145"})).reason,"ACTOR_ID_MISMATCH");
 const role=setup({payload:{state:"active",role:"billing_manager",user:{id:194587145}}});
 assert.equal((await role.verify({repository:"Acme/private-app",organization:"Acme",actor:"alice",actorId:"194587145"})).allowed,false);
});

test("fails closed when GitHub organization membership cannot be verified",async()=>{
 const h=setup({status:403});
 await assert.rejects(()=>h.verify({repository:"Acme/private-app",organization:"Acme",actor:"alice",actorId:"194587145"}),/GITHUB_ORG_MEMBERSHIP_API_403/);
});

test("rejects malformed membership lookup identities before network access",async()=>{
 const h=setup();
 await assert.rejects(()=>h.verify({repository:"Acme/private-app",organization:"Acme",actor:"bad/name",actorId:"1"}),/GITHUB_ORG_MEMBERSHIP_INPUT_INVALID/);
 assert.equal(h.requests.length,0);
});
