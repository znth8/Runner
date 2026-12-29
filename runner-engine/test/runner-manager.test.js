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
 assert.ok(!worker.labels.includes("kit-private"));
 assert.deepEqual(worker.labels,[worker.executionLabel]);
 assert.deepEqual(requested.labels,worker.labels);
 assert.equal(worker.instance.name,requested.runnerName);
 assert.ok(events.some(event=>event.type==="runner.provisioned"&&event.labels.includes(worker.executionLabel)));
});

test("Runner manager restores the unique execution label from registered runner metadata",async()=>{
 const executionLabel="kit-host-cccccccccccccccccccccccccccccccc";
 const instance={id:"worker-2",name:"kit-12345678",repository:"owner/private-app",containerName:"kit-runner-worker-2",volume:"kit-ws-worker-2"};
 const github={listRunners:async()=>[{id:88,name:instance.name,status:"online",labels:[{name:"self-hosted"},{name:"Linux"},{name:"X64"},{name:executionLabel}]}],removeRunner:async()=>null};
 const provider={listManaged:async()=>[instance],inspect:async()=>({healthy:true}),remove:async()=>{},stop:async()=>{}};
 const manager=createRunnerManager({github,provider,audit:{write:async()=>{}}});
 await manager.recover([{repository:"owner/private-app"}]);
 const worker=manager.list({repository:"owner/private-app"})[0];
 assert.equal(worker.executionLabel,executionLabel);
 assert.ok(!worker.labels.includes("kit-private"));
});

test("Runner manager replaces an exhausted ephemeral worker with a different execution label",async()=>{
 let current=null,healthy=true,nextId=0;
 const github={
  createRegistrationToken:async()=>({token:"registration-token-for-test",expiresAt:new Date(Date.now()+60000).toISOString()}),
  listRunners:async()=>current?[{id:current.id,name:current.name,status:"online"}]:[],
  removeRunner:async(id)=>{if(current?.id===id)current=null;}
 };
 const provider={
  provision:async args=>(current={...args,id:++nextId,name:args.runnerName,repository:args.repository}),
  stop:async()=>{},
  remove:async instance=>{if(current?.id===instance.id)current=null;},
  inspect:async()=>({healthy}),
  listManaged:async()=>[]
 };
 const manager=createRunnerManager({github,provider,audit:{write:async()=>{}}});
 const first=await manager.provision("owner/private-app",["kit-private"]);
 healthy=false;
 await manager.reconcileRepository("owner/private-app",["kit-private"],1);
 const second=manager.list({repository:"owner/private-app"})[0];
 assert.equal(second.state,"online");
 assert.notEqual(second.executionLabel,first.executionLabel);
 assert.match(second.executionLabel,/^kit-host-[a-f0-9]{32}$/);
});

test("Runner manager health checks only inspect workers for the requested repository",async()=>{
 const registrations=new Map(),inspected=[];
 const github={
  createRegistrationToken:async()=>({token:"registration-token-for-test",expiresAt:new Date(Date.now()+60000).toISOString()}),
  listRunners:async repository=>{
   const worker=registrations.get(repository);
   return worker?[{id:worker.id,name:worker.name,status:"online"}]:[];
  },
  removeRunner:async()=>null
 };
 const provider={
  provision:async args=>{
   const instance={id:args.runnerName,name:args.runnerName,repository:args.repository};
   registrations.set(args.repository,instance);
   return instance;
  },
  inspect:async instance=>{inspected.push(instance.repository);return {healthy:true};},
  stop:async()=>{},
  remove:async()=>{},
  listManaged:async()=>[]
 };
 const manager=createRunnerManager({github,provider,audit:{write:async()=>{}}});
 await manager.provision("owner/private-a",["kit-private"]);
 await manager.provision("owner/private-b",["kit-private"]);
 inspected.length=0;
 await manager.healthCheck("owner/private-a");
 assert.deepEqual(inspected,["owner/private-a"]);
});

test("recovery marks legacy workers with a shared profile label unhealthy",async()=>{
 const executionLabel="kit-host-eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
 const instance={id:"worker-legacy",name:"kit-76543210",repository:"owner/private-app",containerName:"kit-runner-legacy",volume:"kit-ws-legacy"};
 const github={listRunners:async()=>[{id:99,name:instance.name,status:"online",labels:[{name:"self-hosted"},{name:"Linux"},{name:"kit-private"},{name:executionLabel}]}],removeRunner:async()=>null};
 const provider={listManaged:async()=>[instance],inspect:async()=>({healthy:true}),remove:async()=>{},stop:async()=>{}};
 const manager=createRunnerManager({github,provider,audit:{write:async()=>{}}});
 await manager.recover([{repository:"owner/private-app",labels:["kit-private"]}]);
 const worker=manager.list({repository:"owner/private-app"})[0];
 assert.equal(worker.state,"unhealthy");
 assert.equal(worker.executionLabel,executionLabel);
});
