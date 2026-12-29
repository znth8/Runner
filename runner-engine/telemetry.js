import {appendFile,mkdir,chmod} from "node:fs/promises";
import path from "node:path";
const SECRET_KEY=/(token|secret|password|private.?key|authorization|cookie)/i;
function redact(value,depth=0){if(depth>8)return "[DEPTH_LIMIT]";if(Array.isArray(value))return value.slice(0,100).map(x=>redact(x,depth+1));if(value&&typeof value==="object"){const out={};for(const [key,item] of Object.entries(value).slice(0,100))out[key]=SECRET_KEY.test(key)?"[REDACTED]":redact(item,depth+1);return out;}if(typeof value==="string")return value.slice(0,4096);return value;}
export function createAuditLog({filePath}={}){if(typeof filePath!=="string"||!path.isAbsolute(filePath))throw new Error("AUDIT_PATH_MUST_BE_ABSOLUTE");return Object.freeze({async write(event){await mkdir(path.dirname(filePath),{recursive:true,mode:0o700});await appendFile(filePath,JSON.stringify(redact({...event,recordedAt:new Date().toISOString()}))+"\n",{encoding:"utf8",mode:0o600});await chmod(filePath,0o600);}});}
