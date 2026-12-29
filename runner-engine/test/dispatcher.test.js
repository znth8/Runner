import test from "node:test";
import assert from "node:assert/strict";
import {createGitHubWorkflowDispatcher} from "../dispatcher.js";

test("dispatcher requires configured base label and unique Runner-host label",async()=>{
 const requests=[];const executionLabel="kit-host-dddddddddddddddddddddddddddddddd";
 const dispatcher=createGitHubWorkflowDispatcher({
  installationTokenProvider:async()=> "x".repeat(32),
  fetchImpl:async(url,options)=>(requests.push({url,options}),{ok:true,status:204}),
  allowedRepositories:["znth8/Runner"],
  allowedLabels:{"znth8/Runner":["kit-private"]},
  allowedWorkflows:{"znth8/Runner":["runner-host-build.yml"]}
 });
 await dispatcher.dispatch({repository:"znth8/Runner",workflow:"runner-host-build.yml",ref:"main",runnerLabel:executionLabel,baseRunnerLabel:"kit-private",inputs:{kit_job_id:"job-1"}});
 const body=JSON.parse(requests[0].options.body);
 assert.equal(body.inputs.kit_runner_label,executionLabel);
 await assert.rejects(()=>dispatcher.dispatch({repository:"znth8/Runner",workflow:"runner-host-build.yml",ref:"main",runnerLabel:"kit-private",baseRunnerLabel:"kit-private"}),/RUNNER_HOST_LABEL_INVALID/);
 await assert.rejects(()=>dispatcher.dispatch({repository:"znth8/Runner",workflow:"runner-host-build.yml",ref:"main",runnerLabel:executionLabel,baseRunnerLabel:"other"}),/RUNNER_LABEL_NOT_ALLOWED/);
});
