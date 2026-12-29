import test from "node:test";
import assert from "node:assert/strict";
import {createGitHubActionsProvider} from "../provider-github-actions.js";
import {createCircleCIProvider} from "../provider-circleci.js";
import {createHttpProviderAdapter} from "../provider-http.js";

const job={id:"provider-test-1",repository:"owner/repo",command:{name:"build"},inputs:{workflow:"runner-build.yml",ref:"main"}};

test("GitHub Actions adapter is disabled unless zero-cost entitlement is verified",async()=>{
 let dispatches=0;
 const provider=createGitHubActionsProvider({dispatcher:{dispatch:async()=>{dispatches++;return {runId:1};}},commands:["build"],buildOnlyWorkflows:["runner-build.yml"]});
 await assert.rejects(()=>provider.submit_job(job),/PROVIDER_DISABLED_COST_UNVERIFIED/);
 assert.equal(dispatches,0);
});

test("GitHub Actions adapter submits only explicitly allowlisted build workflows",async()=>{
 const calls=[];
 const provider=createGitHubActionsProvider({enabled:true,freeTierVerified:true,estimatedCostMinor:0,commands:["build"],buildOnlyWorkflows:["runner-build.yml"],dispatcher:{dispatch:async x=>(calls.push(x),{runId:42}),getRun:async()=>({status:"completed",conclusion:"success"}),findRun:async()=>null,cancelRun:async()=>({ok:true}),collectArtifacts:async()=>[]}});
 const accepted=await provider.submit_job(job);
 assert.equal(accepted.runId,42);
 assert.equal(calls.length,1);
 assert.equal(calls[0].workflow,"runner-build.yml");
 assert.equal((await provider.get_job_status({runId:42,repository:"owner/repo",workflow:"runner-build.yml"})).state,"succeeded");
 await assert.rejects(()=>provider.submit_job({...job,inputs:{workflow:"deploy.yml"}}),/GITHUB_WORKFLOW_NOT_VERIFIED_BUILD_ONLY/);
});

test("CircleCI adapter never calls remote API without explicit free build-only configuration",async()=>{
 let calls=0;
 const provider=createCircleCIProvider({projectSlug:"gh/owner/repo",credentialProvider:async()=>"fake-token",fetchImpl:async()=>{calls++;return {ok:true,status:200,json:async()=>({id:"pipeline-1"})};}});
 await assert.rejects(()=>provider.submit_job(job),/PROVIDER_DISABLED_COST_OR_BUILD_POLICY/);
 assert.equal(calls,0);
});

test("CircleCI adapter restricts branch and pipeline parameters before network access",async()=>{
 let calls=0;
 const provider=createCircleCIProvider({projectSlug:"gh/owner/repo",credentialProvider:async()=>"fake-token",fetchImpl:async()=>{calls++;return {ok:true,status:201,json:async()=>({id:"pipeline-2",number:2,state:"created"})};},enabled:true,freeTierVerified:true,estimatedCostMinor:0,buildOnly:true,allowedBranches:["main"],allowedParameters:["fast"]});
 await assert.rejects(()=>provider.submit_job({...job,inputs:{...job.inputs,ref:"production"}}),/CIRCLECI_BRANCH_NOT_ALLOWED/);
 await assert.rejects(()=>provider.submit_job({...job,inputs:{...job.inputs,parameters:{unapproved:"x"}}}),/CIRCLECI_PIPELINE_PARAMETER_NOT_ALLOWED/);
 assert.equal(calls,0);
 const accepted=await provider.submit_job({...job,inputs:{...job.inputs,parameters:{fast:true}}});
 assert.equal(accepted.runId,"pipeline-2");
 assert.equal(calls,1);
});

test("generic HTTP adapter fails closed and passes credentials only to transport",async()=>{
 const seen=[];
 const provider=createHttpProviderAdapter({id:"mock-http",capabilities:{commands:["build"]},transport:async x=>(seen.push(x),{ok:true}),credentialProvider:async()=>"opaque-test-credential",enabled:false,freeTierVerified:true,estimatedCostMinor:0});
 await assert.rejects(()=>provider.submit_job(job),/PROVIDER_DISABLED_COST_UNVERIFIED/);
 assert.equal(seen.length,0);
 const enabled=createHttpProviderAdapter({id:"mock-http",capabilities:{commands:["build"]},transport:async x=>(seen.push(x),{ok:true}),credentialProvider:async()=>"opaque-test-credential",enabled:true,freeTierVerified:true,estimatedCostMinor:0});
 assert.deepEqual(await enabled.submit_job(job),{ok:true});
 assert.equal(seen[0].credential,"opaque-test-credential");
});
