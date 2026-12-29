import {createSign} from "node:crypto";

const API="https://api.github.com";
function validRepository(repo){if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo??""))throw new Error("INVALID_REPOSITORY");return repo;}
function validPermissions(value){
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("INVALID_GITHUB_APP_PERMISSIONS");
 const entries=Object.entries(value);
 if(entries.length!==1)throw new Error("GITHUB_APP_PERMISSION_NOT_ALLOWED");
 const [name,level]=entries[0];
 const allowed=(name==="members"&&level==="read")||
  (["administration","actions"].includes(name)&&["read","write"].includes(level));
 if(!allowed)throw new Error("GITHUB_APP_PERMISSION_NOT_ALLOWED");
 return Object.fromEntries(entries);
}
function appJwt(appId,privateKey,now){
 const encode=value=>Buffer.from(JSON.stringify(value)).toString("base64url");
 const header=encode({alg:"RS256",typ:"JWT"}),payload=encode({iat:Math.floor(now/1000)-60,exp:Math.floor(now/1000)+540,iss:String(appId)});
 const input=header+"."+payload,signer=createSign("RSA-SHA256");signer.update(input);signer.end();
 return input+"."+signer.sign(privateKey).toString("base64url");
}
export function createGitHubAppInstallationTokenProvider({appId,installationIdProvider,privateKeyProvider,fetchImpl=globalThis.fetch,clock=()=>Date.now()}={}){
 if(typeof appId!=="string"&&typeof appId!=="number")throw new Error("GITHUB_APP_ID_REQUIRED");
 if(typeof installationIdProvider!=="function"||typeof privateKeyProvider!=="function"||typeof fetchImpl!=="function")throw new Error("GITHUB_APP_TOKEN_DEPENDENCIES_REQUIRED");
 const cache=new Map();
 return async function installationTokenProvider({repository,permissions}={}){
  validRepository(repository);const allowed=validPermissions(permissions);
  const cacheKey=repository+":"+JSON.stringify(allowed),now=clock(),cached=cache.get(cacheKey);
  if(cached&&cached.expiresAt-now>60_000)return cached.token;
  const installationId=await installationIdProvider({repository});
  if(!/^[0-9]+$/.test(String(installationId)))throw new Error("GITHUB_INSTALLATION_ID_INVALID");
  const privateKey=await privateKeyProvider({purpose:"github-app-jwt-signing",repository});
  if(typeof privateKey!=="string"||!privateKey.includes("PRIVATE KEY"))throw new Error("GITHUB_APP_PRIVATE_KEY_UNAVAILABLE");
  const jwt=appJwt(appId,privateKey,now),repoName=repository.split("/")[1];
  const response=await fetchImpl(API+"/app/installations/"+String(installationId)+"/access_tokens",{
   method:"POST",
   headers:{accept:"application/vnd.github+json",authorization:"Bearer "+jwt,"x-github-api-version":"2022-11-28","content-type":"application/json"},
   body:JSON.stringify(allowed.members?{permissions:allowed}:{repositories:[repoName],permissions:allowed}),
   redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)
  });
  if(!response.ok)throw new Error("GITHUB_APP_TOKEN_API_"+response.status);
  const data=await response.json();
  if(typeof data?.token!=="string"||data.token.length<20||!Number.isFinite(Date.parse(data.expires_at)))throw new Error("GITHUB_APP_TOKEN_RESPONSE_INVALID");
  cache.set(cacheKey,{token:data.token,expiresAt:Date.parse(data.expires_at)});
  return data.token;
 };
}

function validRepo(repo){if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo??""))throw new Error("INVALID_REPOSITORY");return repo;}
export function createGitHubRunnerApi({installationTokenProvider,fetchImpl=globalThis.fetch}={}){
 if(typeof installationTokenProvider!=="function")throw new Error("GITHUB_APP_TOKEN_PROVIDER_REQUIRED");
 if(typeof fetchImpl!=="function")throw new Error("FETCH_REQUIRED");
 async function request(repository,path,method="POST"){
  validRepo(repository);const token=await installationTokenProvider({repository,permissions:{administration:method==="GET"?"read":"write"}});
  if(typeof token!=="string"||token.length<20||token.length>8192)throw new Error("GITHUB_INSTALLATION_TOKEN_INVALID");
  const response=await fetchImpl(API+"/repos/"+repository+"/actions/runners/"+path,{method,headers:{accept:"application/vnd.github+json",authorization:"Bearer "+token,"x-github-api-version":"2022-11-28"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
  if(!response.ok){const error=new Error("GITHUB_RUNNER_API_"+response.status);error.code="GITHUB_RUNNER_API_"+response.status;throw error;}
  return response.status===204?null:response.json();
 }
 return Object.freeze({
  async createRegistrationToken(repo){const d=await request(repo,"registration-token");if(typeof d?.token!=="string"||!d.token||!Number.isFinite(Date.parse(d.expires_at)))throw new Error("GITHUB_REGISTRATION_TOKEN_INVALID");return Object.freeze({token:d.token,expiresAt:d.expires_at});},
  async createRemovalToken(repo){const d=await request(repo,"remove-token");if(typeof d?.token!=="string"||!d.token)throw new Error("GITHUB_REMOVAL_TOKEN_INVALID");return d.token;},
  async listRunners(repo){const d=await request(repo,"","GET");return Array.isArray(d?.runners)?d.runners:[];},
  async removeRunner(repo,id){if(!Number.isInteger(id)||id<1)throw new Error("INVALID_RUNNER_ID");return request(repo,String(id),"DELETE");}
 });
}


export function createGitHubOrgMembershipVerifier({installationTokenProvider,fetchImpl=globalThis.fetch}={}) {
 if(typeof installationTokenProvider!=="function"||typeof fetchImpl!=="function")throw new Error("GITHUB_ORG_MEMBERSHIP_DEPENDENCIES_REQUIRED");
 return async function verifyOrganizationMembership({repository,organization,actor,actorId,allowedRoles=["admin","member"]}={}) {
  validRepository(repository);
  if(typeof organization!=="string"||! /^[A-Za-z0-9-]{1,39}$/.test(organization)||
     typeof actor!=="string"||! /^[A-Za-z0-9-]{1,39}$/.test(actor)||
     typeof actorId!=="string"||! /^\d+$/.test(actorId)||
     !Array.isArray(allowedRoles)||allowedRoles.length===0||
     allowedRoles.some(role=>!["admin","member"].includes(role)))throw new Error("GITHUB_ORG_MEMBERSHIP_INPUT_INVALID");
  const token=await installationTokenProvider({repository,permissions:{members:"read"}});
  if(typeof token!=="string"||token.length<20||token.length>8192)throw new Error("GITHUB_INSTALLATION_TOKEN_INVALID");
  const response=await fetchImpl(API+"/orgs/"+encodeURIComponent(organization)+"/memberships/"+encodeURIComponent(actor),{
   method:"GET",
   headers:{accept:"application/vnd.github+json",authorization:"Bearer "+token,"x-github-api-version":"2022-11-28"},
   redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)
  });
  if(response.status===404)return Object.freeze({allowed:false,reason:"NOT_ORGANIZATION_MEMBER",role:null});
  if(!response.ok)throw new Error("GITHUB_ORG_MEMBERSHIP_API_"+response.status);
  const data=await response.json();
  const returnedId=String(data?.user?.id??"");
  const active=data?.state==="active";
  const role=typeof data?.role==="string"?data.role:null;
  const allowed=active&&returnedId===actorId&&allowedRoles.includes(role);
  return Object.freeze({allowed,reason:allowed?null:!active?"MEMBERSHIP_NOT_ACTIVE":returnedId!==actorId?"ACTOR_ID_MISMATCH":"ORGANIZATION_ROLE_NOT_ALLOWED",role});
 };
}
