import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {createGitHubAppInstallationTokenProvider} from "../github.js";

const {privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});

function setup(){
 const calls=[];
 const provider=createGitHubAppInstallationTokenProvider({
  appId:"12345",
  installationIdProvider:async({repository})=>{assert.equal(repository,"Acme/private-app");return 987;},
  privateKeyProvider:async()=>"-----BEGIN PRIVATE KEY-----\n"+privateKey.export({type:"pkcs8",format:"pem"}).split("\n").slice(1,-2).join("\n")+"\n-----END PRIVATE KEY-----\n",
  fetchImpl:async(url,options)=>{
   calls.push({url:String(url),options,body:JSON.parse(options.body)});
   return new Response(JSON.stringify({token:"github-installation-token-123456",expires_at:new Date(Date.now()+3600000).toISOString()}),{status:201,headers:{"content-type":"application/json"}});
  }
 });
 return {provider,calls};
}

test("requests only Members read and no repository grants for organization membership checks",async()=>{
 const h=setup();
 await h.provider({repository:"Acme/private-app",permissions:{members:"read"}});
 assert.deepEqual(h.calls[0].body,{permissions:{members:"read"}});
});

test("keeps repository scope for Actions and Administration runner operations",async()=>{
 const h=setup();
 await h.provider({repository:"Acme/private-app",permissions:{actions:"write"}});
 assert.deepEqual(h.calls[0].body,{repositories:["private-app"],permissions:{actions:"write"}});
});

test("rejects any permission outside the explicitly supported read/write set",async()=>{
 const h=setup();
 await assert.rejects(()=>h.provider({repository:"Acme/private-app",permissions:{members:"write"}}),/GITHUB_APP_PERMISSION_NOT_ALLOWED/);
 await assert.rejects(()=>h.provider({repository:"Acme/private-app",permissions:{contents:"read"}}),/GITHUB_APP_PERMISSION_NOT_ALLOWED/);
 assert.equal(h.calls.length,0);
});
