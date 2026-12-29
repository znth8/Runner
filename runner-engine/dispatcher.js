import {assertRunnerRepository, assertRunnerOnlyRepositories} from "./runner-scope.js";

const API="https://api.github.com";
const validRepository=value=>/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value??"");
export function createGitHubWorkflowDispatcher({installationTokenProvider,fetchImpl=globalThis.fetch,allowedRepositories=[],allowedLabels={},allowedWorkflows={}}={}) {
 if(typeof installationTokenProvider!=="function"||typeof fetchImpl!=="function")throw new Error("GITHUB_DISPATCH_DEPENDENCIES_REQUIRED");
 assertRunnerOnlyRepositories(allowedRepositories);
 const repositories=new Set(allowedRepositories),labels=new Map(Object.entries(allowedLabels).map(([repo,values])=>[repo,new Set(values)])),workflows=new Map(Object.entries(allowedWorkflows).map(([repo,values])=>[repo,new Set(values)]));
 function assertWorkflow(repository,workflow){assertRunnerRepository(repository);if(!repositories.has(repository)||!workflows.get(repository)?.has(workflow))throw new Error("WORKFLOW_NOT_ALLOWED");}
 async function call(repository,path,method,body) {
  if(!validRepository(repository)||!repositories.has(repository))throw new Error("REPOSITORY_NOT_ALLOWED");
  const token=await installationTokenProvider({repository,permissions:{actions:method==="GET"?"read":"write"}});
  if(typeof token!=="string"||token.length<20||token.length>8192)throw new Error("GITHUB_INSTALLATION_TOKEN_INVALID");
  const response=await fetchImpl(API+"/repos/"+repository+path,{method,headers:{accept:"application/vnd.github+json",authorization:"Bearer "+token,"x-github-api-version":"2022-11-28","content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error("GITHUB_ACTIONS_API_"+response.status);
  return response.status===204||response.status===202?null:response.json();
 }
 return Object.freeze({
  async dispatch({repository,workflow,ref,inputs={},runnerLabel,baseRunnerLabel}) {
   if(typeof workflow!=="string"||! /^[A-Za-z0-9_.-]+\.ya?ml$/.test(workflow))throw new Error("INVALID_WORKFLOW_FILE");
   assertWorkflow(repository,workflow);
   if(typeof ref!=="string"||!ref||ref.length>255)throw new Error("INVALID_WORKFLOW_REF");
   if(typeof baseRunnerLabel!=="string"||!labels.get(repository)?.has(baseRunnerLabel))throw new Error("RUNNER_LABEL_NOT_ALLOWED");
   if(typeof runnerLabel!=="string"||!/^kit-host-[a-f0-9]{32}$/.test(runnerLabel))throw new Error("RUNNER_HOST_LABEL_INVALID");
   if(!inputs||typeof inputs!=="object"||Array.isArray(inputs))throw new Error("INVALID_WORKFLOW_INPUTS");
   const safeInputs={};
   for(const [key,value] of Object.entries(inputs)){if(!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)||typeof value!=="string"||value.length>1024)throw new Error("INVALID_WORKFLOW_INPUT");safeInputs[key]=value;}
   safeInputs.kit_runner_label=runnerLabel;
   await call(repository,"/actions/workflows/"+encodeURIComponent(workflow)+"/dispatches","POST",{ref,inputs:safeInputs});
   return Object.freeze({accepted:true,repository,workflow,ref,runnerLabel,baseRunnerLabel,acceptedAt:new Date().toISOString()});
  },
  async cancelRun({repository,workflow,runId}) {
   assertWorkflow(repository,workflow);
   if(!/^[0-9]+$/.test(String(runId)))throw new Error("INVALID_WORKFLOW_RUN_ID");
   await call(repository,"/actions/runs/"+String(runId)+"/cancel","POST",{});
   return Object.freeze({accepted:true,runId:String(runId)});
  },
  async getRun({repository,workflow,runId}) {
   assertWorkflow(repository,workflow);if(!/^[0-9]+$/.test(String(runId)))throw new Error("INVALID_WORKFLOW_RUN_ID");
   const r=await call(repository,"/actions/runs/"+String(runId),"GET");return {id:r.id,displayTitle:r.display_title,status:r.status,conclusion:r.conclusion,htmlUrl:r.html_url,headSha:r.head_sha};
  },
  async findRun({repository,workflow,branch,displayTitle}) {
   const runs=await this.listRuns({repository,workflow,branch});
   return runs.find(run=>run.displayTitle===displayTitle)||null;
  },
  async collectArtifacts({repository,runId}) {
   if(!validRepository(repository)||!repositories.has(repository)||!/^[0-9]+$/.test(String(runId)))throw new Error("ARTIFACT_RUN_REFERENCE_INVALID");
   const data=await call(repository,"/actions/runs/"+String(runId)+"/artifacts","GET");
   return Array.isArray(data?.artifacts)?data.artifacts.map(a=>({id:a.id,name:a.name,size:a.size_in_bytes,expired:a.expired,archiveUrl:a.archive_download_url,sha256:a.digest||null})): [];
  },
  async listRuns({repository,workflow,branch}) {
   assertWorkflow(repository,workflow);
   const query=new URLSearchParams({per_page:"100",event:"workflow_dispatch"});if(branch)query.set("branch",branch);
   const data=await call(repository,"/actions/workflows/"+encodeURIComponent(workflow)+"/runs?"+query.toString(),"GET");
   return Array.isArray(data?.workflow_runs)?data.workflow_runs.map(r=>({id:r.id,displayTitle:r.display_title,status:r.status,conclusion:r.conclusion,headSha:r.head_sha,createdAt:r.created_at,updatedAt:r.updated_at,htmlUrl:r.html_url})): [];
  }
 });
}
