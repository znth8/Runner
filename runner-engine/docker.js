import {spawn} from "node:child_process";
import {randomUUID,createHash} from "node:crypto";
function run(cmd,args,{timeoutMs=30000,input}={}){return new Promise((resolve,reject)=>{const p=spawn(cmd,args,{stdio:["pipe","pipe","pipe"],shell:false,windowsHide:true});let out="",err="",done=false;const finish=(e,v)=>{if(done)return;done=true;clearTimeout(timer);e?reject(e):resolve(v);};const timer=setTimeout(()=>{p.kill("SIGKILL");finish(new Error("DOCKER_COMMAND_TIMEOUT"));},timeoutMs);p.stdout.on("data",c=>{out+=c;if(out.length>1e6)p.kill("SIGKILL");});p.stderr.on("data",c=>{err+=c;if(err.length>1e6)p.kill("SIGKILL");});p.on("error",finish);p.on("close",code=>code===0?finish(null,out.trim()):finish(new Error("DOCKER_EXIT_"+code+": "+err.slice(-4000))));p.stdin.end(input);});}

const DEFAULT_EGRESS_HOSTS=["github.com","api.github.com","*.actions.githubusercontent.com","codeload.github.com","objects.githubusercontent.com","objects-origin.githubusercontent.com","github-registry-files.githubusercontent.com","raw.githubusercontent.com","pkg.actions.githubusercontent.com","pipelines.actions.githubusercontent.com","results-receiver.actions.githubusercontent.com","*.blob.core.windows.net","github-releases.githubusercontent.com","release-assets.githubusercontent.com","nodejs.org","registry.npmjs.org","npmjs.com"];
async function ensureEgress({docker,repository,networkName,gatewayImage,allowedHosts}) {
 if(!Array.isArray(allowedHosts)||allowedHosts.length===0||allowedHosts.some(h=>typeof h!=="string"||h!==h.trim()||h.length>255||h.includes("*")&&!h.startsWith("*.")||h.startsWith("*.")&&(!/^[A-Za-z0-9.-]+$/.test(h.slice(2))||h.slice(2).includes("*"))||!h.startsWith("*.")&&!/^[A-Za-z0-9.-]+$/.test(h)))throw new Error("INVALID_EGRESS_ALLOWLIST");
 const hosts=[...new Set(allowedHosts)].sort(),hash=createHash("sha256").update(JSON.stringify(hosts)).digest("hex");
 const gateway="kit-egress-"+createHash("sha256").update(repository).digest("hex").slice(0,12);
 await run(docker,["network","inspect",networkName]).catch(async()=>run(docker,["network","create","--driver","bridge","--internal","--label","kit.managed=true","--label","kit.repository="+repository,networkName]));
 const internal=await run(docker,["network","inspect","--format","{{.Internal}}",networkName]);if(internal!=="true")throw new Error("RUNNER_NETWORK_NOT_INTERNAL");
 const current=await run(docker,["inspect","--format","{{index .Config.Labels \"kit.allowlist-sha256\"}}",gateway]).catch(()=>null);
 const gatewayState=await run(docker,["inspect","--format","{{.State.Status}}",gateway]).catch(()=>null);
 if(current!==hash||gatewayState!=="running") {
  await run(docker,["rm","-f",gateway]).catch(()=>{});
  await run(docker,["run","-d","--name",gateway,"--label","kit.managed=true","--label","kit.role=egress-gateway","--label","kit.repository="+repository,"--label","kit.allowlist-sha256="+hash,"--network","bridge","--read-only","--tmpfs","/tmp:rw,noexec,nosuid,size=16m","--cap-drop","ALL","--security-opt","no-new-privileges","--user","1001:1001","--cpus","0.5","--memory","128m","--memory-swap","128m","--pids-limit","64","--env","KIT_EGRESS_ALLOWED_HOSTS="+JSON.stringify(hosts),gatewayImage]);
 }
 const networks=JSON.parse(await run(docker,["inspect","--format","{{json .NetworkSettings.Networks}}",gateway]));
 if(!networks.bridge)await run(docker,["network","connect","bridge",gateway]);
 if(!networks[networkName])await run(docker,["network","connect","--alias","kit-egress-proxy",networkName,gateway]);
 return {gateway,hosts};
}

export function createDockerRunnerProvider({image="kit-github-runner:local",gatewayImage="kit-egress-gateway:local",docker="docker",cpu=2,memoryMb=4096,pidsLimit=256,networkForRepository,resourcesForRepository=()=>({}),allowedHostsForRepository=()=>DEFAULT_EGRESS_HOSTS}={}) {
 if(!/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,180}$/.test(image)||!/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,180}$/.test(gatewayImage))throw new Error("INVALID_RUNNER_IMAGE");
 for(const [n,v,min,max] of [["cpu",cpu,1,16],["memory",memoryMb,512,65536],["pids",pidsLimit,32,4096]])if(!Number.isInteger(v)||v<min||v>max)throw new Error("INVALID_RESOURCE_LIMIT_"+n.toUpperCase());
 return Object.freeze({
  async provision({repository,labels,registrationToken,runnerName}) {
   if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository??""))throw new Error("INVALID_REPOSITORY");if(!registrationToken)throw new Error("REGISTRATION_TOKEN_REQUIRED");if(!Array.isArray(labels)||labels.some(x=>typeof x!=="string"||!/^[A-Za-z0-9_.-]{1,64}$/.test(x)))throw new Error("INVALID_RUNNER_LABELS");
   const limits={cpu,memoryMb,pidsLimit,...(resourcesForRepository(repository)||{})};
   for(const [n,v,min,max] of [["cpu",limits.cpu,1,16],["memory",limits.memoryMb,512,65536],["pids",limits.pidsLimit,32,4096]])if(!Number.isInteger(v)||v<min||v>max)throw new Error("INVALID_REPOSITORY_RESOURCE_LIMIT_"+n.toUpperCase());
   const id=randomUUID(),name=runnerName||"kit-"+id.slice(0,8),container="kit-runner-"+id,volume="kit-ws-"+id;
   const networkName=typeof networkForRepository==="function"?networkForRepository(repository):"kit-egress-"+repository.toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,40)+"-"+createHash("sha256").update(repository).digest("hex").slice(0,8);
   if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(networkName))throw new Error("INVALID_RUNNER_NETWORK");
   const allowedHosts=allowedHostsForRepository(repository);await ensureEgress({docker,repository,networkName,gatewayImage,allowedHosts});
   await run(docker,["volume","create","--label","kit.managed=true","--label","kit.repository="+repository,"--label","kit.runner-id="+id,volume]);
   try{
    await run(docker,["run","--rm","--network","none","--user","0","--mount","type=volume,src="+volume+",dst=/workspace","--entrypoint","chown",image,"-R","1001:1001","/workspace"]);
    await run(docker,["run","-d","--name",container,"--label","kit.managed=true","--label","kit.repository="+repository,"--label","kit.runner-id="+id,"--label","kit.runner-name="+name,"--cpus",String(limits.cpu),"--memory",limits.memoryMb+"m","--memory-swap",limits.memoryMb+"m","--pids-limit",String(limits.pidsLimit),"--read-only","--tmpfs","/runner-state:rw,nosuid,size=512m,uid=1001,gid=1001,mode=0700","--tmpfs","/home/runner:rw,nosuid,size=512m,uid=1001,gid=1001,mode=0700","--tmpfs","/tmp:rw,noexec,nosuid,size=256m","--tmpfs","/run:rw,noexec,nosuid,size=64m","--network",networkName,"--env","HTTP_PROXY=http://kit-egress-proxy:3128","--env","HTTPS_PROXY=http://kit-egress-proxy:3128","--env","http_proxy=http://kit-egress-proxy:3128","--env","https_proxy=http://kit-egress-proxy:3128","--env","NO_PROXY=localhost,127.0.0.1,::1","--env","no_proxy=localhost,127.0.0.1,::1","--cap-drop","ALL","--security-opt","no-new-privileges","--user","1001:1001","--env","HOME=/home/runner","--mount","type=volume,src="+volume+",dst=/runner-state/_work","--env","RUNNER_REPOSITORY="+repository,"--env","RUNNER_NAME="+name,"--env","RUNNER_LABELS="+[...new Set(labels)].join(","),image]);
    await run(docker,["exec","-i",container,"/usr/local/bin/kit-runner-register"],{input:registrationToken+"\n"});
    return Object.freeze({id,name,containerName:container,volume,repository,labels:[...labels]});
   }catch(e){await run(docker,["rm","-f",container]).catch(()=>{});await run(docker,["volume","rm",volume]).catch(()=>{});throw e;}
  },
  async listManaged(){
   const raw=await run(docker,["ps","-a","--filter","label=kit.managed=true","--format","{{json .}}"]);
   const containers=raw.split("\n").filter(Boolean).map(line=>JSON.parse(line)).map(row=>{
    const labels=Object.fromEntries(String(row.Labels||"").split(",").map(pair=>{const i=pair.indexOf("=");return i<0?[pair,""]:[pair.slice(0,i),pair.slice(i+1)];}));
    const repository=labels["kit.repository"],id=labels["kit.runner-id"],name=labels["kit.runner-name"];
    if(!repository||!id||!name)return null;
    return {id,name,containerName:row.Names,volume:"kit-ws-"+id,repository,labels:[],state:row.State};
   }).filter(Boolean);
   const volumeRaw=await run(docker,["volume","ls","--filter","label=kit.managed=true","--format","{{json .}}"]);
   const activeIds=new Set(containers.map(item=>item.id));
   for(const line of volumeRaw.split("\n").filter(Boolean)){const volume=JSON.parse(line),labels=Object.fromEntries(String(volume.Labels||"").split(",").map(pair=>{const i=pair.indexOf("=");return i<0?[pair,""]:[pair.slice(0,i),pair.slice(i+1)];}));const id=labels["kit.runner-id"];if(id&&!activeIds.has(id))await run(docker,["volume","rm",volume.Name]).catch(()=>{});}
   return containers;
  },
  async inspect(i){const s=await run(docker,["inspect","--format","{{.State.Status}}",i.containerName]);if(s!=="running")return {status:s,healthy:false};try{await run(docker,["exec",i.containerName,"pgrep","-f","Runner.Listener"]);return {status:s,healthy:true};}catch{return {status:s,healthy:false};}},
  async stop(i){await run(docker,["stop","--time","10",i.containerName]).catch(()=>{});},
  async remove(i){const container=await run(docker,["inspect","--format","{{.Id}}",i.containerName]).catch(()=>null);if(container)await run(docker,["rm","-f",i.containerName]);const volume=await run(docker,["volume","inspect","--format","{{.Name}}",i.volume]).catch(()=>null);if(volume)await run(docker,["volume","rm",i.volume]);},
  async cleanupRepository(repository){const gateway="kit-egress-"+createHash("sha256").update(repository).digest("hex").slice(0,12),network=networkForRepository?networkForRepository(repository):"kit-egress-"+repository.toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,40)+"-"+createHash("sha256").update(repository).digest("hex").slice(0,8);const exists=await run(docker,["inspect","--format","{{.Id}}",gateway]).catch(()=>null);if(exists)await run(docker,["rm","-f",gateway]);const networkExists=await run(docker,["network","inspect","--format","{{.Name}}",network]).catch(()=>null);if(networkExists)await run(docker,["network","rm",network]);return true;},
  async gatewayLogs(repository,tail=200){const name="kit-egress-"+createHash("sha256").update(repository).digest("hex").slice(0,12);return (await run(docker,["logs","--tail",String(Math.min(Math.max(tail,1),1000)),name])).slice(-100000);},
  async logs(i,tail=200){
   const raw=await run(docker,["exec",i.containerName,"bash","-lc","cat /runner-state/runner.log 2>/dev/null; for f in /runner-state/_diag/*.log; do [ -f \"$f\" ] && cat \"$f\"; done"]);
   return raw.slice(-Math.min(Math.max(tail,1),1000)*400).replace(/(Bearer\s+)[A-Za-z0-9._~-]+/gi,"$1[REDACTED]").replace(/(token[=: ]+)[^\s]+/gi,"$1[REDACTED]");
  }
 });
}