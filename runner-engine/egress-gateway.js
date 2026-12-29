import http from "node:http";
import net from "node:net";
import dns from "node:dns";

const blocked4=new net.BlockList(),blocked6=new net.BlockList();
for(const [range,prefix] of [["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],["169.254.0.0",16],["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],["192.88.99.0",24],["192.168.0.0",16],["198.18.0.0",15],["198.51.100.0",24],["203.0.113.0",24],["224.0.0.0",4],["240.0.0.0",4]])blocked4.addSubnet(range,prefix,"ipv4");
for(const [range,prefix] of [["::",96],["::ffff:0:0",96],["64:ff9b::",96],["64:ff9b:1::",48],["100::",64],["2001::",23],["2001:db8::",32],["2002::",16],["3fff::",20],["fc00::",7],["fe80::",10],["fec0::",10],["ff00::",8]])blocked6.addSubnet(range,prefix,"ipv6");

function publicAddress(item) {
  const family=item?.family,address=item?.address;
  if((family!==4&&family!==6)||typeof address!=="string"||!net.isIP(address))return false;
  if(family===6&&address.toLowerCase().includes(":ffff:"))return false;
  return !(family===4?blocked4:blocked6).check(address,family===4?"ipv4":"ipv6");
}
function hostName(value) {
  if(typeof value!=="string"||value!==value.trim()||value.length>253||value.includes("*")||/[\s/@?#:]/.test(value))throw new Error("INVALID_PROXY_HOST");
  const host=value.toLowerCase().replace(/\.$/,""),labels=host.split(".");
  if(labels.length<2||net.isIP(host)||["localhost","local","internal","test","invalid"].some(s=>host===s||host.endsWith("."+s))||labels.some(x=>!x||x.length>63||!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(x)))throw new Error("INVALID_PROXY_HOST");
  return host;
}
function allowRule(value) {
  if(typeof value!=="string"||value!==value.trim()||value.length>255)throw new Error("INVALID_PROXY_ALLOWLIST");
  return value.startsWith("*.")?"*."+hostName(value.slice(2)):hostName(value);
}
function isAllowed(host,rules) {
  for(const rule of rules){if(rule===host)return true;if(rule.startsWith("*.")&&host.endsWith(rule.slice(1))&&host!==rule.slice(2))return true;}
  return false;
}
function authority(value) {
  if(typeof value!=="string"||value.length>260||!value.endsWith(":443"))throw new Error("CONNECT_PORT_DENIED");
  let parsed;try{parsed=new URL("https://"+value);}catch{throw new Error("INVALID_CONNECT_AUTHORITY");}
  if((parsed.port&&parsed.port!=="443")||parsed.username||parsed.password||parsed.pathname!=="/"||parsed.search||parsed.hash)throw new Error("INVALID_CONNECT_AUTHORITY");
  return hostName(parsed.hostname);
}
function withTimeout(promise,ms,code) {
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(code)),ms);timer.unref?.();})]).finally(()=>clearTimeout(timer));
}
const allowed=JSON.parse(process.env.KIT_EGRESS_ALLOWED_HOSTS||"[]").map(allowRule);
if(allowed.length===0)throw new Error("KIT_EGRESS_ALLOWLIST_REQUIRED");
const server=http.createServer((_req,res)=>{res.writeHead(405,{"connection":"close"});res.end("CONNECT only");});
server.maxConnections=128;
const clients=new Set(),upstreams=new Set();
server.on("connect",async(req,client,head)=>{
  clients.add(client);client.once("close",()=>clients.delete(client));
  let upstream,connectTimer=null,established=false;
  const reject=status=>{if(!client.destroyed)client.end("HTTP/1.1 "+status+" Connection: close\r\n\r\n");if(upstream&&!upstream.destroyed)upstream.destroy();};
  try {
    if(clients.size>128)throw new Error("CONNECTION_LIMIT");
    const host=authority(req.url);
    if(!isAllowed(host,allowed))throw new Error("DESTINATION_NOT_ALLOWLISTED");
    if(req.headers.host&&req.headers.host.toLowerCase()!==req.url.toLowerCase())throw new Error("CONNECT_AUTHORITY_MISMATCH");
    const addresses=await withTimeout(dns.promises.lookup(host,{all:true,verbatim:true}),5000,"DNS_TIMEOUT");
    if(!Array.isArray(addresses)||addresses.length===0||addresses.some(item=>!publicAddress(item)))throw new Error("NON_PUBLIC_DNS_RESULT");
    const target=addresses[0];
    upstream=net.connect({host:target.address,port:443});
    connectTimer=setTimeout(()=>upstream.destroy(new Error("CONNECT_TIMEOUT")),10000);
    upstream.setTimeout(30000,()=>upstream.destroy(new Error("UPSTREAM_IDLE_TIMEOUT")));
    upstreams.add(upstream);
    upstream.once("connect",()=>{
      if(connectTimer)clearTimeout(connectTimer);connectTimer=null;
      established=true;
      client.write("HTTP/1.1 200 Connection Established\r\nProxy-Agent: KIT-Egress-Gateway\r\n\r\n");
      if(head?.length)upstream.write(head);
      client.pipe(upstream);upstream.pipe(client);
      process.stdout.write(JSON.stringify({event:"tunnel_open",host,ipFamily:target.family,at:new Date().toISOString()})+"\n");
    });
    upstream.once("close",()=>{
      if(connectTimer)clearTimeout(connectTimer);
      upstreams.delete(upstream);
      if(!established)reject(502);
    });
    upstream.once("error",()=>{if(!established)reject(502);else client.destroy();});
    client.once("close",()=>{if(upstream&&!upstream.destroyed)upstream.destroy();});
  } catch(error) {
    process.stdout.write(JSON.stringify({event:"tunnel_denied",reason:String(error?.message||"DENIED").slice(0,120),at:new Date().toISOString()})+"\n");
    reject(error?.message==="CONNECTION_LIMIT"?503:403);
  }
});
const listenPort=process.env.KIT_EGRESS_PORT===undefined?3128:Number(process.env.KIT_EGRESS_PORT);
if(!Number.isInteger(listenPort)||listenPort<0||listenPort>65535)throw new Error("INVALID_EGRESS_PORT");
server.listen(listenPort,"0.0.0.0",()=>process.stdout.write(JSON.stringify({event:"gateway_ready",port:server.address().port,allowlistCount:allowed.length})+"\n"));
for(const signal of ["SIGTERM","SIGINT"])process.on(signal,()=>{server.close();for(const socket of clients)socket.destroy();for(const socket of upstreams)socket.destroy();process.exit(0);});
