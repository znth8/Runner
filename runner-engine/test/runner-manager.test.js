import test from "node:test";
import assert from "node:assert/strict";
import {createRunnerManager} from "../manager.js";

test("Runner manager registers a unique per-worker execution label",async()=>{
 let requested;const events=[];
 const github={
  createRegistrationToken:async()=>({token:"registration-token-for-test",expiresAt:new Date(Date.now()+60000).toISOString()}),
  listRunners:async()=>[{id:77,name:requested.runnerName,status:"online"}],
  removeRunner:async()=>null
 };
 const provider={
  provision:async args=>(requested={...args,id:"worker-1",name:args.runnerName}),
  stop:async()=>{},remove:async()=>{},inspect:async()=>({healthy:true}),listManaged:async()=>[]
 };
 const manager=createRunnerManager({github,provider,audit:{write:async event=>events.push(event)}});
 const worker=await manager.provision("owner/private-app",["kit-private"]);
 assert.match(worker.executionLabel,/^kit-host-[a-f0-9]{32}$/);
 assert.ok(worker.labels.includes("kit-private"));
 assert.ok(worker.labels.includes(worker.executionLabel));
 assert.deepEqual(requested.labels,worker.labels);
 assert.equal(worker.instance.name,requested.runnerName);
 assert.ok(events.some(event=>event.type==="runner.provisioned"&&event.labels.includes(worker.executionLabel)));
});

test("Runner manager restores the unique execution label from registered runner metadata",async()=>{
 const executionLabel="kit-host-cccccccccccccccccccccccccccccccc";
 const instance={id:"worker-2",name:"kit-12345678",repository:"owner/private-app",containerName:"kit-runner-worker-2",volume:"kit-ws-worker-2"};
 const github={listRunners:async()=>[{id:88,name:instance.name,status:"online",labels:[{name:"kit-private"},{name:executionLabel}]}],removeRunner:async()=>null};
 const provider={listManaged:async()=>[instance],inspect:async()=>({healthy:true}),remove:async()=>{},stop:async()=>{}};
 const manager=createRunnerManager({github,provider,audit:{write:async()=>{}}});
 await manager.recover([{repository:"owner/private-app"}]);
 const worker=manager.list({repository:"owner/private-app"})[0];
 assert.equal(worker.executionLabel,executionLabel);
 assert.ok(worker.labels.includes("kit-private"));
});
