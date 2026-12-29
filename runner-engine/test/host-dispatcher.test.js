import test from "node:test";
import assert from "node:assert/strict";
import {createHostDispatchLoop} from "../host-dispatcher.js";

const profile={repository:"owner/private-app",labels:["kit-private"],runnerLabel:"kit-private"};
const labelA="kit-host-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const labelB="kit-host-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function harness({queue=["job-1","job-2"]}={}){
 const jobsById=new Map(queue.map(id=>[id,{id,state:"queued"}]));
 const dispatches=[],reconciles=[],scales=[],events=[],healthChecks=[];
 let worker=null,workerNumber=0,reconcileCalls=0,expirationSweeps=0;
 const jobs={
  expireStale:async()=>{expirationSweeps++;return [];},
  list:async({repository})=>[...jobsById.values()].filter(j=>j.repository===repository||!j.repository),
  reconcile:async id=>{
   const job=jobsById.get(id);reconcileCalls++;
   if(job?.state==="dispatching"&&reconcileCalls>=2){job.state="succeeded";job.repository=profile.repository;worker=null;}
   return job;
  },
  dispatchNext:async({repository,runnerLabel,executionLabel})=>{
   const job=[...jobsById.values()].find(j=>j.state==="queued");
   if(!job)return null;
   job.repository=repository;job.state="dispatching";job.runnerLabel=runnerLabel;job.executionLabel=executionLabel;
   dispatches.push({id:job.id,runnerLabel,executionLabel});
   return job;
  }
 };
 const manager={
  healthCheck:async repository=>{healthChecks.push(repository);return [];},
  cleanup:async(id,reason)=>{scales.push({cleanup:id,reason});worker=null;},
  list:({repository}={})=>worker&&worker.state==="online"&&(!repository||worker.repository===repository)?[{...worker}]:[],
  reconcileRepository:async(repository,labels,desired)=>{
   scales.push({desired,repository});
   if(desired===0){worker=null;return {repository,online:0,desired};}
   if(!worker){
    workerNumber++;
    worker={repository,state:"online",executionLabel:workerNumber===1?labelA:labelB};
   }
   return {repository,online:1,desired};
  }
 };
 const loop=createHostDispatchLoop({repositories:[profile],manager,jobs,audit:{write:async e=>events.push(e)}});
 return {jobsById,dispatches,reconciles,scales,events,loop,manager,healthChecks,expirationSweeps:()=>expirationSweeps};
}

test("runs one timeout-expiration sweep for every host dispatch tick",async()=>{
 const h=harness({queue:[]});
 await h.loop.tick();
 assert.equal(h.expirationSweeps(),1);
 await h.loop.tick();
 assert.equal(h.expirationSweeps(),2);
});

test("provisions only when queued work exists and scales to zero when the queue empties",async()=>{
 const h=harness({queue:[]});
 await h.loop.tick();
 assert.equal(h.manager.list({repository:profile.repository}).length,0);
 assert.deepEqual(h.scales.map(x=>x.desired),[0]);
});

test("dispatches only one job to an ephemeral worker even when multiple jobs are queued",async()=>{
 const h=harness();
 await h.loop.tick();
 assert.equal(h.dispatches.length,1);
 assert.equal(h.dispatches[0].id,"job-1");
 assert.equal(h.dispatches[0].executionLabel,labelA);
 await h.loop.tick();
 assert.equal(h.dispatches.length,1);
 assert.equal(h.jobsById.get("job-2").state,"queued");
});

test("reconciles a completed ephemeral job before provisioning a fresh worker for the next job",async()=>{
 const h=harness();
 await h.loop.tick();
 assert.equal(h.dispatches.length,1);
 await h.loop.tick();
 assert.equal(h.dispatches.length,1);
 // The fake lifecycle reports the first job terminal on its reconciliation tick.
 await h.loop.tick();
 assert.equal(h.dispatches.length,2);
 assert.equal(h.dispatches[1].id,"job-2");
 assert.equal(h.dispatches[1].executionLabel,labelB);
});

test("does not provision a replacement worker while an already-dispatched job is in flight",async()=>{
 const h=harness({queue:["job-1"]});
 await h.loop.tick();
 assert.equal(h.dispatches.length,1);
 const initialProvisionCount=h.scales.filter(item=>item.desired===1).length;
 h.manager.list=()=>[{id:"lost-worker",state:"unhealthy",executionLabel:labelA}];
 await h.loop.tick();
 assert.deepEqual(h.scales.at(-1),{cleanup:"lost-worker",reason:"inflight-job-worker-unhealthy"});
 assert.deepEqual(h.healthChecks,[profile.repository]);
 assert.equal(h.scales.filter(item=>item.desired===1).length,initialProvisionCount);
 assert.equal(h.dispatches.length,1);
});
