import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PersistentJobQueue} from "../persistent-queue.js";

const input=(overrides={})=>({
 repository:"owner/private-app",
 workflow:"build.yml",
 ref:"main",
 labels:["kit-private"],
 idempotencyKey:"commit:abc123:build",
 ...overrides
});

test("persistent queue deduplicates concurrent submissions per repository",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"runner-idempotency-"));
 const file=join(dir,"jobs.json");
 try {
  const first=await PersistentJobQueue.open({filePath:file});
  const second=await PersistentJobQueue.open({filePath:file});
  const [a,b]=await Promise.all([first.enqueue(input()),second.enqueue(input())]);
  assert.equal(a.id,b.id);
  assert.equal((await first.list({repository:"owner/private-app"})).length,1);
 } finally { await rm(dir,{recursive:true,force:true}); }
});

test("idempotency keys are isolated by repository and survive restart",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"runner-idempotency-"));
 const file=join(dir,"jobs.json");
 try {
  const queue=await PersistentJobQueue.open({filePath:file});
  const a=await queue.enqueue(input());
  const b=await queue.enqueue(input({repository:"owner/another-private-app"}));
  assert.notEqual(a.id,b.id);
  const restarted=await PersistentJobQueue.open({filePath:file});
  const duplicate=await restarted.enqueue(input());
  assert.equal(duplicate.id,a.id);
  assert.equal((await restarted.list({repository:"owner/another-private-app"})).length,1);
 } finally { await rm(dir,{recursive:true,force:true}); }
});

test("invalid idempotency keys are rejected",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"runner-idempotency-"));
 try {
  const queue=await PersistentJobQueue.open({filePath:join(dir,"jobs.json")});
  await assert.rejects(()=>queue.enqueue(input({idempotencyKey:"bad\nkey"})),/INVALID_IDEMPOTENCY_KEY/);
  await assert.rejects(()=>queue.enqueue(input({idempotencyKey:""})),/INVALID_IDEMPOTENCY_KEY/);
 } finally { await rm(dir,{recursive:true,force:true}); }
});

test("reusing an idempotency key for different work is rejected",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"runner-idempotency-"));
 try {
  const queue=await PersistentJobQueue.open({filePath:join(dir,"jobs.json")});
  await queue.enqueue(input());
  await assert.rejects(()=>queue.enqueue(input({ref:"release"})),/IDEMPOTENCY_KEY_CONFLICT/);
 } finally { await rm(dir,{recursive:true,force:true}); }
});

test("queued jobs can be marked timed out durably and are not redispatched after restart",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"runner-queue-timeout-"));
 const file=join(dir,"jobs.json");
 try {
  const queue=await PersistentJobQueue.open({filePath:file});
  const queued=await queue.enqueue(input({idempotencyKey:"timeout:runner:build"}));
  const expired=await queue.transition(queued.id,"timed_out",{lastErrorCode:"RUNNER_CAPACITY_TIMEOUT"});
  assert.equal(expired.state,"timed_out");
  const restarted=await PersistentJobQueue.open({filePath:file});
  assert.equal((await restarted.get(queued.id)).state,"timed_out");
  assert.equal((await restarted.list({state:"queued"})).length,0);
 } finally { await rm(dir,{recursive:true,force:true}); }
});
